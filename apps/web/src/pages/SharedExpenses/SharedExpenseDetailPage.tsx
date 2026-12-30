import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ActionMenuItem } from "../../components/ActionMenu";
import { Card } from "../../components/Card";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { FormView } from "../../components/FormView";
import { RecordPager } from "../../components/FormView/RecordPager";
import { historyOwner, ownedState } from "../../utils/recordPager";
import { discardState } from "../../utils/discardState";
import { removedRecordBackState } from "../../hooks/useKeepListFocus";
import { routes } from "../../constants/routes";
import { useAuth } from "../../hooks/useAuth";
import * as sharedExpensesClient from "../../services/sharedExpenses.client";
import type { FormViewTab } from "../../types/common.types";
import { formatSharedExpenseTotal, sharedExpenseOrigin } from "../../utils/sharedExpenseOrigin";
import { SharedExpenseGeneralTab } from "./components/SharedExpenseGeneralTab";
import { SharedExpenseParticipantsTab } from "./components/SharedExpenseParticipantsTab";
import { useDeleteSharedExpense } from "./hooks/useDeleteSharedExpense";
import { useSharedExpenseForm } from "./hooks/useSharedExpenseForm";
import { splitDirectionLabel } from "./utils/sharedExpenseDisplay";

const listLink = `${routes.debts}?tab=sharedExpenses`;

/** Shared Expense Form View at `/debts/shared-expenses/:id`: owners edit title and status and jump to the transaction to manage participants; participants get a read-only view. Unknown or inaccessible ids show the same not-found state. */
export function SharedExpenseDetailPage() {
  const { id = "" } = useParams();
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const sharedExpenseQuery = useQuery({
    queryKey: ["shared-expense", id],
    queryFn: async () => (await sharedExpensesClient.getSharedExpense(id)).sharedExpense
  });
  const sharedExpense = sharedExpenseQuery.data ?? null;
  const draft = useSharedExpenseForm(sharedExpense);
  const deleteMutation = useDeleteSharedExpense();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const recordPager = { id, path: routes.sharedExpense };
  if (sharedExpenseQuery.isLoading) {
    return <Card>Loading...</Card>;
  }
  if (!sharedExpense) {
    return (
      <Card>
        <h1 className="text-xl font-semibold">Shared expense not found</h1>
        <Link to={listLink} className="text-pine underline">
          Back to shared expenses
        </Link>
        <RecordPager config={recordPager} />
      </Card>
    );
  }

  const isOwner = sharedExpense.ownerUserId === auth.user?.id;
  const origin = sharedExpenseOrigin(sharedExpense);
  const transactionRoute = sharedExpense.transactionId ? routes.transaction(sharedExpense.transactionId) : null;
  const listState = ownedState(location.state);
  const state = { from: location.pathname, ...(listState && { list: listState, owner: historyOwner() }) };

  const tabs: FormViewTab[] = [
    {
      id: "general",
      label: "General",
      content: (
        <SharedExpenseGeneralTab
          sharedExpense={sharedExpense}
          draft={draft}
          readOnly={!isOwner}
          currentUserId={auth.user?.id}
        />
      )
    },
    {
      id: "participants",
      label: "Participants",
      content: (
        <SharedExpenseParticipantsTab
          sharedExpense={sharedExpense}
          currentUserId={auth.user?.id}
          onManage={
            isOwner && transactionRoute
              ? () => navigate(`${transactionRoute}?tab=sharing`, { state })
              : undefined
          }
        />
      )
    }
  ];

  return (
    <Card>
      <FormView
        title={sharedExpense.title}
        subtitle={`${formatSharedExpenseTotal(sharedExpense)} · ${splitDirectionLabel(sharedExpense, auth.user?.id)}${origin.deleted ? " · Original transaction deleted" : ""}`}
        draft={draft}
        tabs={tabs}
        backLink={{ to: listLink, label: "Back to shared expenses" }}
        recordPager={recordPager}
        actions={
          isOwner ? (
            <>
              {transactionRoute ? (
                <>
                  <ActionMenuItem onClick={() => navigate(`${transactionRoute}?tab=sharing`, { state })}>
                    Manage participants
                  </ActionMenuItem>
                  <ActionMenuItem onClick={() => navigate(transactionRoute, { state })}>
                    Open transaction
                  </ActionMenuItem>
                </>
              ) : null}
              <ActionMenuItem variant="danger" disabled={deleteMutation.isPending} onClick={() => setConfirmingDelete(true)}>
                Delete shared expense
              </ActionMenuItem>
            </>
          ) : undefined
        }
      />
      {deleteMutation.error ? (
        <p role="alert" className="mt-3 text-sm text-coral dark:text-orange-300">
          {deleteMutation.error.message}
        </p>
      ) : null}
      {confirmingDelete ? (
        <ConfirmDialog
          title="Delete shared expense?"
          body="This permanently removes the shared expense, its participants and shares, payment history and settlements for everyone, and notifies the participants. Every transaction stays as it is, including the original transaction and any settlement transactions."
          confirmLabel="Delete shared expense"
          requireText={sharedExpense.title}
          pending={deleteMutation.isPending}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={() =>
            deleteMutation.mutate(sharedExpense.id, {
              onSuccess: () => navigate(listLink, { replace: true, state: discardState(location.pathname, removedRecordBackState(sharedExpense.id, location.state)) }),
              onSettled: () => setConfirmingDelete(false)
            })
          }
        />
      ) : null}
    </Card>
  );
}
