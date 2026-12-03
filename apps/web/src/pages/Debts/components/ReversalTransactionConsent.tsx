import { useQuery } from "@tanstack/react-query";
import { getTransaction } from "../../../services/transactions.client";
import { formatMoney } from "../../../utils/currency";
import { formatTransactionDate } from "../../../utils/dateTime";
import type { ReversalConsent } from "../../../types/debts.types";

/** Shows only the caller's linked transaction and records consent against the version displayed. */
export function ReversalTransactionConsent({
  transactionId,
  consent,
  onChange,
  disabled
}: {
  transactionId?: string | null;
  consent: ReversalConsent;
  onChange: (consent: ReversalConsent) => void;
  disabled?: boolean;
}) {
  const query = useQuery({
    queryKey: ["transactions", transactionId],
    queryFn: () => getTransaction(transactionId!),
    enabled: Boolean(transactionId),
    retry: false
  });
  const transaction = query.data?.transaction;
  if (!transactionId)
    return (
      <p role="status">
        No linked transaction to remove (direct settlement or already deleted).
      </p>
    );
  if (query.isPending) return <p role="status">Loading your transaction…</p>;
  if (query.error)
    return (
      <p role="alert">{query.error.message} Your transaction will be kept.</p>
    );
  if (!transaction) return <p role="status">No linked transaction to remove.</p>;
  return (
    <div className="grid gap-2 rounded-md border border-slate-200 p-3 dark:border-slate-700">
      <p>
        Your transaction: {transaction.name} ·{" "}
        {formatMoney(transaction.amount, transaction.executionCurrency)} ·{" "}
        {formatTransactionDate(transaction)}
      </p>
      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          disabled={disabled}
          checked={consent.removeMyTransaction}
          onChange={(event) =>
            onChange(
              event.target.checked
                ? {
                    removeMyTransaction: true,
                    ownTransactionUpdatedAt: transaction.updatedAt
                  }
                : { removeMyTransaction: false }
            )
          }
        />
        Also remove my transaction (the one created by this settlement)
      </label>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Leave unchecked to keep this transaction in your ledger. Check it to
        delete it together with the reversal. The other person decides about
        their own transaction separately.
      </p>
    </div>
  );
}
