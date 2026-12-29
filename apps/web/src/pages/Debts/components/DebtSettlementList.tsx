import { useState } from "react";
import { Button } from "../../../components/Button";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import type { Debt, SettlementRequest } from "../../../types/debts.types";
import { formatMoney } from "../../../utils/currency";
import { formatTransactionDate } from "../../../utils/dateTime";
import { formatPublicUser } from "../../../utils/publicUser";
import { formatEnumLabel } from "../../../utils/enumLabels";
import { useHideSettlement } from "../hooks/useHideSettlement";
import { RequestReversalDialog } from "./RequestReversalDialog";
import {
  hasDeletedLinkedTransaction,
  isAppliedSettlementRequest,
  isDirectSettlementRequest,
  isReturnSettlement,
  LINKED_TRANSACTION_DELETED_LABEL
} from "../utils/debtDisplay";

/** A direct settlement is its creditor's own word, so they take it back without approval. */
function isOwnDirect(request: SettlementRequest, viewerUserId: string) {
  return isDirectSettlementRequest(request) && request.creditorUserId === viewerUserId;
}

/** Resolved history for both parties, with private hiding and mutually approved reversal actions. */
export function DebtSettlementList({
  debt,
  viewerUserId,
  highlightedSettlementId,
  onlyReversed
}: {
  debt: Debt;
  viewerUserId?: string;
  /** Settlement row to highlight; every row is addressable as `settlement-<id>` for deep links. */
  highlightedSettlementId?: string | null;
  /** Lists only reversed settlements, for the Settled History "Reversed settlements" section. */
  onlyReversed?: boolean;
}) {
  const hide = useHideSettlement();
  const [hiding, setHiding] = useState<SettlementRequest | null>(null);
  const [reversing, setReversing] = useState<SettlementRequest | null>(null);
  const resolved = (debt.settlementRequests ?? []).filter(
    (request) =>
      request.status !== "pending" &&
      (!onlyReversed || request.status === "reversed")
  );
  if (!viewerUserId || resolved.length === 0) return null;
  return (
    <div className="mt-2 grid gap-2">
      {resolved.map((request) => {
        const open = request.reversals?.some(
          (attempt) => attempt.status === "requested"
        );
        return (
          <div
            key={request.id}
            id={`settlement-${request.id}`}
            className={`grid min-w-0 gap-2 break-words text-xs text-slate-500 dark:text-slate-400 ${
              highlightedSettlementId === request.id
                ? "rounded-md border border-pine bg-mint p-2 dark:border-emerald-500 dark:bg-emerald-950"
                : ""
            }`}
          >
            <div>
              {request.status === "rejected" || request.status === "withdrawn" ? (
                <>
                  <span
                    className={`mr-2 rounded px-2 py-1 ${
                      request.status === "rejected"
                        ? "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300"
                        : "bg-slate-200 dark:bg-slate-700"
                    }`}
                  >
                    {formatEnumLabel(request.status)}
                  </span>
                  Settlement request of{" "}
                  {formatMoney(request.amount, debt.currency)} on{" "}
                  {formatTransactionDate({ date: request.updatedAt })}
                </>
              ) : (
                <>
                  {request.status === "reversed" ? (
                    <span className="mr-2 rounded bg-slate-200 px-2 py-1 dark:bg-slate-700">
                      Reversed
                    </span>
                  ) : request.status === "approved" ? (
                    <span className="mr-2 rounded bg-emerald-100 px-2 py-1 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      Approved
                    </span>
                  ) : null}
                  Settlement of {formatMoney(request.amount, debt.currency)}
                  {request.approvedAt
                    ? ` on ${formatTransactionDate({ date: request.approvedAt })}`
                    : ""}
                  {hasDeletedLinkedTransaction(request)
                    ? ` · ${LINKED_TRANSACTION_DELETED_LABEL}`
                    : ""}
                  {request.status === "approved" &&
                  !isAppliedSettlementRequest(request)
                    ? " · Never applied (history only)"
                    : ""}
                  {isReturnSettlement(debt, request) ? " · Money returned" : ""}
                  {isDirectSettlementRequest(request) && request.note ? ` · ${request.note}` : ""}
                  {isDirectSettlementRequest(request) && !request.note
                    ? " · Settled directly: no transactions were created and no balance changed. Record the payment as a transaction in your own ledger if you want it there."
                    : ""}
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                disabled={hide.isPending || open}
                aria-label={`Hide settlement of ${formatMoney(request.amount, debt.currency)} on ${formatTransactionDate({ date: request.approvedAt ?? request.updatedAt })}`}
                onClick={() => setHiding(request)}
              >
                Hide
              </Button>
              {open ? (
                <span>
                  A reversal is open. Hide is available after it closes.
                </span>
              ) : request.status === "approved" &&
                isAppliedSettlementRequest(request) ? (
                <Button
                  variant="secondary"
                  aria-label={`${isOwnDirect(request, viewerUserId) ? "Undo" : "Request reversal of"} settlement of ${formatMoney(request.amount, debt.currency)} on ${formatTransactionDate({ date: request.approvedAt ?? request.updatedAt })}`}
                  onClick={() => setReversing(request)}
                >
                  {isOwnDirect(request, viewerUserId) ? "Undo" : "Request reversal"}
                </Button>
              ) : null}
            </div>
            {request.reversals?.map((attempt) =>
              attempt.status === "approved" && attempt.resolvedByUserId === attempt.requestedByUserId ? (
                <p key={attempt.id}>
                  Undone by {formatPublicUser(attempt.requestedBy)} on {formatTransactionDate({ date: attempt.createdAt })}
                </p>
              ) : (
                <div key={attempt.id}>
                  <p>
                    {formatPublicUser(attempt.requestedBy)} requested a reversal
                    on {formatTransactionDate({ date: attempt.createdAt })}
                  </p>
                  {attempt.status !== "requested" ? (
                    <p>
                      {attempt.status === "voided"
                        ? "Closed because the shared expense was deleted"
                        : `${attempt.status.charAt(0).toUpperCase()}${attempt.status.slice(1)} by ${formatPublicUser(attempt.status === "cancelled" ? attempt.requestedBy : attempt.counterparty)}`}
                      {attempt.resolvedAt
                        ? ` on ${formatTransactionDate({ date: attempt.resolvedAt })}`
                        : ""}
                    </p>
                  ) : null}
                </div>
              )
            )}
          </div>
        );
      })}
      {hide.error ? <p role="alert">{hide.error.message}</p> : null}
      {reversing ? (
        <RequestReversalDialog
          request={reversing}
          viewerUserId={viewerUserId}
          onClose={() => setReversing(null)}
        />
      ) : null}
      {hiding ? (
        <ConfirmDialog
          title="Hide settlement?"
          body="Removes it from your history only. The other person still sees it, and nothing else changes."
          confirmLabel="Hide"
          pending={hide.isPending}
          onCancel={() => setHiding(null)}
          onConfirm={() =>
            hide.mutate(hiding.id, { onSuccess: () => setHiding(null) })
          }
        />
      ) : null}
    </div>
  );
}
