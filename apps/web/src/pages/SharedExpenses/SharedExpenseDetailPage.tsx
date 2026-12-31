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
import { ConsequenceList } from "../../components/ConsequenceList";
import { confirmationOf } from "../../utils/confirmation";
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
        backLink={
          location.state?.from === routes.reports || location.state?.from === routes.categories
            ? { to: location.state.from, label: "Back" }
            : { to: listLink, label: "Back to shared expenses" }
        }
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
      {deleteMutation.error && !confirmationOf(deleteMutation.error) ? (
        <p role="alert" className="mt-3 text-sm text-coral dark:text-orange-300">
          {deleteMutation.error.message}
        </p>
      ) : null}
      {confirmingDelete ? (
        <ConfirmDialog
          title="Delete shared expense?"
          body={
            confirmationOf(deleteMutation.error) ? (
              <>
                <p>Other people are affected. Their shares are cancelled and anything they paid is owed back to them:</p>
                <ConsequenceList consequences={confirmationOf(deleteMutation.error)!.consequences} />
              </>
            ) : (
              "This removes the sharing for everyone and notifies the participants. Accepted or paid shares are cancelled and kept with their history. Every transaction stays as it is."
            )
          }
          confirmLabel="Delete shared expense"
          focusCancel={Boolean(confirmationOf(deleteMutation.error))}
          requireText={sharedExpense.title}
          pending={deleteMutation.isPending}
          onCancel={() => {
            setConfirmingDelete(false);
            deleteMutation.reset();
          }}
          onConfirm={() =>
            deleteMutation.mutate(
              { id: sharedExpense.id, confirm: confirmationOf(deleteMutation.error)?.confirm },
              {
                onSuccess: () => navigate(listLink, { replace: true, state: discardState(location.pathname, removedRecordBackState(sharedExpense.id, location.state)) }),
                // Stays open only to ask about consequences.
                onSettled: (_data, error) => setConfirmingDelete(Boolean(confirmationOf(error)))
              }
            )
          }
        />
      ) : null}
    </Card>
  );
}
