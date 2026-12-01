import { useState } from "react";
import { Button } from "../../../components/Button";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import type { Debt, SettlementRequest } from "../../../types/debts.types";
import { formatMoney } from "../../../utils/currency";
import { formatTransactionDate } from "../../../utils/dateTime";
import { useDeleteSettlement } from "../hooks/useDeleteSettlement";
import {
  hasDeletedLinkedTransaction,
  isAppliedSettlementRequest,
  isDirectSettlementRequest,
  LINKED_TRANSACTION_DELETED_LABEL
} from "../utils/debtDisplay";

/**
 * Resolved settlement rows of a debt. Rejected requests are history for both parties; approved rows are shown only to the creditor. Applied rows get a Delete action that restores the debt and
 * leaves every transaction untouched; approved rows that were never applied stay visible as history without one.
 */
export function DebtSettlementList({
  debt,
  viewerUserId
}: {
  debt: Debt;
  viewerUserId?: string;
}) {
  const deleteMutation = useDeleteSettlement();
  const [deleting, setDeleting] = useState<SettlementRequest | null>(null);
  const isCreditor = debt.creditorUserId === viewerUserId;
  const resolved = (debt.settlementRequests ?? []).filter(
    (request) =>
      request.status === "rejected" ||
      (isCreditor && request.status === "approved")
  );

  if (!viewerUserId || resolved.length === 0) return null;

  return (
    <div className="mt-2 grid gap-1">
      {resolved.map((request) =>
        request.status === "rejected" ? (
          <div
            key={request.id}
            className="text-xs text-slate-500 dark:text-slate-400"
          >
            <span className="mr-2 rounded bg-rose-100 px-1.5 py-0.5 font-medium text-rose-800 dark:bg-rose-950 dark:text-rose-300">
              Rejected
            </span>
            Settlement request of {formatMoney(request.amount, debt.currency)}{" "}
            on {formatTransactionDate({ date: request.updatedAt })}
          </div>
        ) : (
          <div
            key={request.id}
            className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400"
          >
            <span>
              Settlement of {formatMoney(request.amount, debt.currency)}
              {request.approvedAt
                ? ` on ${formatTransactionDate({ date: request.approvedAt })}`
                : ""}
              {hasDeletedLinkedTransaction(request)
                ? ` · ${LINKED_TRANSACTION_DELETED_LABEL}`
                : ""}
              {isAppliedSettlementRequest(request)
                ? ""
                : " · Never applied (history only)"}
              {isDirectSettlementRequest(request)
                ? " · Settled directly: no transactions were created and no balance changed. Record the payment as a transaction in your own ledger if you want it there."
                : ""}
            </span>
            {isAppliedSettlementRequest(request) ? (
              <Button
                type="button"
                variant="secondary"
                className="min-h-8 px-3 py-1 text-xs"
                disabled={deleteMutation.isPending}
                onClick={() => setDeleting(request)}
              >
                Delete settlement
              </Button>
            ) : null}
          </div>
        )
      )}
      {deleteMutation.error ? (
        <p role="alert" className="text-xs text-coral dark:text-orange-300">
          {deleteMutation.error.message}
        </p>
      ) : null}
      {deleting ? (
        <ConfirmDialog
          title="Delete settlement?"
          body={`This removes the ${formatMoney(deleting.amount, debt.currency)} settlement and restores the amount as owed. Your transactions and the debtor's transactions are not changed, and the debtor is notified.`}
          confirmLabel="Delete settlement"
          pending={deleteMutation.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={() =>
            deleteMutation.mutate(deleting.id, {
              onSettled: () => setDeleting(null)
            })
          }
        />
      ) : null}
    </div>
  );
}
