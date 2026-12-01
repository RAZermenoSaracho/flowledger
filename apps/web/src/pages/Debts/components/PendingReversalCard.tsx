import { useState } from "react";
import { Button } from "../../../components/Button";
import type {
  ProjectedReversal,
  ReversalConsent,
  SettlementRequest
} from "../../../types/debts.types";
import { formatMoney } from "../../../utils/currency";
import { formatPublicUser } from "../../../utils/publicUser";
import { useReversalDecision } from "../hooks/useReversalDecision";
import { ReversalTransactionConsent } from "./ReversalTransactionConsent";

/** Displays an open reversal, with independent transaction consent and the caller's approval result. */
export function PendingReversalCard({
  reversal,
  request,
  onApproved
}: {
  reversal: ProjectedReversal;
  request?: SettlementRequest;
  onApproved?: (message: string) => void;
}) {
  const [consent, setConsent] = useState<ReversalConsent>({
    removeMyTransaction: false
  });
  const { approve, reject, cancel } = useReversalDecision(onApproved);
  const transactionId =
    reversal.myRole === "debtor"
      ? request?.debtorTransactionId
      : request?.creditorTransactionId;
  const pending = approve.isPending || reject.isPending || cancel.isPending;
  const error = approve.error ?? reject.error ?? cancel.error;
  return (
    <div
      id={`reversal-${reversal.id}`}
      className="grid gap-3 rounded-lg border border-slate-200 p-4 text-sm dark:border-slate-700"
    >
      <p className="font-semibold">
        {formatPublicUser(reversal.requestedBy)} requested a reversal of{" "}
        {formatMoney(reversal.amount, reversal.currency)} for{" "}
        {reversal.sharedExpenseTitle}
      </p>
      {approve.data ? (
        <div role="status">{approve.data.message}</div>
      ) : reject.isSuccess ? (
        <p role="status">Reversal rejected.</p>
      ) : cancel.isSuccess ? (
        <p role="status">Reversal cancelled.</p>
      ) : reversal.iRequested ? (
        <>
          <p>
            Waiting for {formatPublicUser(reversal.counterparty)} to approve.
            Nothing changes until the other person approves.
          </p>
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() => cancel.mutate(reversal.id)}
          >
            Cancel
          </Button>
        </>
      ) : (
        <>
          <ReversalTransactionConsent
            transactionId={transactionId}
            consent={consent}
            onChange={setConsent}
            disabled={pending}
          />
          <div className="flex gap-2">
            <Button
              disabled={pending}
              onClick={() => approve.mutate({ id: reversal.id, ...consent })}
            >
              Approve
            </Button>
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => reject.mutate(reversal.id)}
            >
              Reject
            </Button>
          </div>
        </>
      )}
      {error ? <p role="alert">{error.message}</p> : null}
    </div>
  );
}
