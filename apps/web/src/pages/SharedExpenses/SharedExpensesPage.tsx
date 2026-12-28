import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { HighlightMissingNotice } from "../../components/HighlightMissingNotice";
import { useListView, useRememberListView } from "../../hooks/useListView";
import { useAuth } from "../../hooks/useAuth";
import { useScrollToHighlight } from "../../hooks/useScrollToHighlight";
import * as sharedExpensesClient from "../../services/sharedExpenses.client";
import {
  sharedExpenseGroupKey,
  SharedExpensesListCard
} from "./components/SharedExpensesListCard";
import { groupByFields } from "../../utils/groupByFields";

/** Shared expenses list page with search/filter/group controls; rows open the Shared Expense view. */
export function SharedExpensesPage() {
  const auth = useAuth();
  const [searchParams] = useSearchParams();
  const highlightedSharedExpenseId = searchParams.get("sharedExpenseId");
  const highlightedParticipantId = searchParams.get("participantId");
  const view = useListView("sharedExpenses");
  const sharedExpenseQuery = view.query;
  useRememberListView("sharedExpenses", { query: sharedExpenseQuery });

  const sharedExpensesQuery = useQuery({
    queryKey: ["shared-expenses", sharedExpenseQuery],
    queryFn: async () =>
      (
        await sharedExpensesClient.listSharedExpenses({
          where: sharedExpenseQuery.where,
          sort: sharedExpenseQuery.sort
        })
      ).sharedExpenses
  });

  const visibleSharedExpenses = useMemo(() => sharedExpensesQuery.data ?? [], [sharedExpensesQuery.data]);
  const groupedSharedExpenses = useMemo(
    () =>
      groupByFields(visibleSharedExpenses, sharedExpenseQuery.groupBy, sharedExpenseGroupKey),
    [visibleSharedExpenses, sharedExpenseQuery.groupBy]
  );

  useScrollToHighlight(
    highlightedParticipantId
      ? `shared-participant-${highlightedParticipantId}`
      : highlightedSharedExpenseId
        ? `shared-expense-${highlightedSharedExpenseId}`
        : null,
    sharedExpensesQuery.isLoading
  );
  const requestedSharedExpenseId = highlightedSharedExpenseId ?? null;
  const isHighlightMissing =
    Boolean(requestedSharedExpenseId) &&
    !sharedExpenseQuery.where &&
    sharedExpensesQuery.isSuccess &&
    !sharedExpensesQuery.isFetching &&
    !visibleSharedExpenses.some(
      (expense) =>
        expense.id === requestedSharedExpenseId ||
        expense.participants.some((participant) => participant.id === highlightedParticipantId)
    );

  return (
    <div className="grid gap-6">
      <HighlightMissingNotice show={isHighlightMissing} />
      <SharedExpensesListCard
        onQueryChange={view.setQuery}
        searchProps={view.searchProps}
        sharedExpenses={visibleSharedExpenses}
        groupedSharedExpenses={groupedSharedExpenses}
        isLoading={sharedExpensesQuery.isLoading}
        error={sharedExpensesQuery.error?.message}
        highlightedSharedExpenseId={highlightedSharedExpenseId}
        highlightedParticipantId={highlightedParticipantId}
        currentUserId={auth.user?.id}
      />
    </div>
  );
}
