import { useState } from "react";
import { Button } from "../../../components/Button";
import { routes } from "../../../constants/routes";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import type {
  ProjectedReversal,
  ReversalConsent,
  SettlementRequest
} from "../../../types/debts.types";
import { formatMoney } from "../../../utils/currency";
import { formatTransactionDate } from "../../../utils/dateTime";
import { formatPublicUser } from "../../../utils/publicUser";
import { useReversalDecision } from "../hooks/useReversalDecision";
import type { ReversalFeedback } from "../types/debts.types";
import { ReversalTransactionConsent } from "./ReversalTransactionConsent";

/**
 * Card for one open reversal request. `byMe` explains what the requester chose and offers Cancel; `forMe` explains
 * what approving does and offers Approve/Reject with an independent consent checkbox for the viewer's own transaction.
 * Outcomes go to `onFeedback` (a page-level banner), and every action is disabled while a decision or its refetch is pending.
 */
export function ReversalRequestCard({
  reversal,
  request,
  variant,
  isHighlighted,
  onFeedback
}: {
  reversal: ProjectedReversal;
  request?: SettlementRequest;
  variant: "byMe" | "forMe";
  isHighlighted?: boolean;
  onFeedback: (feedback: ReversalFeedback) => void;
}) {
  const [consent, setConsent] = useState<ReversalConsent>({
    removeMyTransaction: false
  });
  const [confirming, setConfirming] = useState<"reject" | "cancel" | null>(
    null
  );
  const { approve, reject, cancel, isBusy } = useReversalDecision(
    onFeedback,
    request
      ? `${routes.debts}?debtId=${encodeURIComponent(request.sharedExpenseParticipantId)}`
      : undefined
  );
  const transactionId =
    reversal.myRole === "debtor"
      ? request?.debtorTransactionId
      : request?.creditorTransactionId;
  const settledOn = request?.approvedAt ?? request?.updatedAt;
  const amount = formatMoney(reversal.amount, reversal.currency);
  const requester = formatPublicUser(reversal.requestedBy);
  const other = formatPublicUser(reversal.counterparty);
  const badge =
    variant === "byMe" ? "Awaiting their response" : "Awaiting your decision";

  return (
    <div
      id={`reversal-${reversal.id}`}
      className={`min-w-0 break-words rounded-md border p-3 text-sm transition ${
        isHighlighted
          ? "border-pine bg-mint dark:border-emerald-500 dark:bg-emerald-950"
          : "border-slate-200 dark:border-slate-800"
      }`}
    >
      <div className="flex flex-col justify-between gap-2 sm:flex-row">
        <div className="min-w-0">
          <p className="font-semibold">{reversal.sharedExpenseTitle}</p>
          <p className="text-slate-500 dark:text-slate-400">
            Settlement of {amount}
            {settledOn
              ? ` on ${formatTransactionDate({ date: settledOn })}`
              : ""}
          </p>
          <p className="text-slate-500 dark:text-slate-400">
            {variant === "byMe"
              ? `You asked ${other} to reverse it on ${formatTransactionDate({ date: reversal.createdAt })}.`
              : `${requester} asked to reverse it on ${formatTransactionDate({ date: reversal.createdAt })}.`}
          </p>
        </div>
        <p className="shrink-0">
          <span className="rounded bg-slate-200 px-2 py-1 text-xs dark:bg-slate-700">
            {badge}
          </span>
        </p>
      </div>
      {variant === "byMe" ? (
        <div className="mt-3 grid gap-2">
          <p>{other} has not responded yet. Nothing changes until they approve.</p>
          <p>
            {reversal.ownRemovesTransaction
              ? "You chose to also remove your own transaction for this settlement if they approve."
              : "You chose to keep your own transaction for this settlement."}{" "}
            If approved, the debt becomes outstanding again, and {other}{" "}
            decides separately about their own transaction.
          </p>
          <div>
            <Button
              variant="secondary"
              disabled={isBusy}
              onClick={() => setConfirming("cancel")}
            >
              Cancel request
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 grid gap-3">
          <p>
            If you approve, the settlement is reversed and the {amount} debt
            becomes outstanding again.
            {reversal.requesterRemovesTransaction === true
              ? ` ${requester} chose to also remove their own transaction.`
              : reversal.requesterRemovesTransaction === false
                ? ` ${requester} chose to keep their own transaction.`
                : ""}{" "}
            Your own transaction is your choice below and never affects theirs.
          </p>
          <ReversalTransactionConsent
            transactionId={transactionId}
            consent={consent}
            onChange={setConsent}
            disabled={isBusy}
          />
          <p className="text-slate-500 dark:text-slate-400">
            Approve reverses the settlement. Reject keeps it as it is and
            lets {requester} know.
          </p>
          <div className="grid gap-2 sm:grid-cols-2 sm:max-w-md">
            <Button
              className="w-full"
              disabled={isBusy}
              onClick={() => approve.mutate({ id: reversal.id, ...consent })}
            >
              Approve
            </Button>
            <Button
              variant="danger"
              className="w-full"
              disabled={isBusy}
              onClick={() => setConfirming("reject")}
            >
              Reject
            </Button>
          </div>
        </div>
      )}
      {confirming === "reject" ? (
        <ConfirmDialog
          title="Reject reversal request?"
          body={`The settlement stays as it is and ${requester} is told you rejected the reversal.`}
          confirmLabel="Reject reversal"
          pending={isBusy}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null);
            reject.mutate(reversal.id);
          }}
        />
      ) : null}
      {confirming === "cancel" ? (
        <ConfirmDialog
          title="Cancel reversal request?"
          body={`${other} will no longer be asked, and the settlement stays as it is.`}
          confirmLabel="Cancel request"
          pending={isBusy}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null);
            cancel.mutate(reversal.id);
          }}
        />
      ) : null}
    </div>
  );
}
