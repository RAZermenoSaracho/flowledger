import type { ApprovalPreview } from "../../../types/debts.types";
import { formatMoney } from "../../../utils/currency";

/**
 * Shows the transactions approval would create: the creditor's own income in full and the requester's expense as an
 * amount only (the server never sends the requester's account or category). Blockers are listed as actionable errors.
 */
export function ApprovalPreviewPanel({
  preview,
  isLoading,
  error,
  requesterName
}: {
  preview: ApprovalPreview | undefined;
  isLoading: boolean;
  error: string | null;
  requesterName: string;
}) {
  if (error) {
    return (
      <p role="alert" className="text-sm text-coral dark:text-orange-300">
        {error}
      </p>
    );
  }
  if (!preview) {
    return isLoading ? <p className="text-sm text-slate-500">Checking what approval will create...</p> : null;
  }

  const { own, counterparty, debt, blockers } = preview;
  return (
    <div aria-label="Transactions created on approval" className="grid gap-2 rounded-md border border-slate-200 p-3 text-sm dark:border-slate-800">
      <p className="font-semibold">Transactions created on approval</p>
      {own ? (
        <p>
          Your income: {formatMoney(own.amount, own.currency)} into {own.account.name}
          {own.accountAmount && own.account.currency !== own.currency
            ? ` (${formatMoney(own.accountAmount, own.account.currency)})`
            : ""}
          {own.category ? `, category ${own.category.name}` : ""}
          {own.expenseOffsetCategory ? `, offsetting ${own.expenseOffsetCategory.name}` : ""}
        </p>
      ) : null}
      <p>
        {requesterName}&apos;s expense: {formatMoney(counterparty.amount, counterparty.currency)} from their own account
        (their account details are private).
      </p>
      <p className="text-slate-500 dark:text-slate-400">
        Outstanding {formatMoney(debt.outstandingBefore, preview.currency)} becomes{" "}
        {formatMoney(debt.outstandingAfter, preview.currency)}. Both transactions are dated when you approve.
      </p>
      {blockers.map((blocker) => (
        <p key={`${blocker.side}-${blocker.message}`} role="alert" className="text-coral dark:text-orange-300">
          {blocker.message}
        </p>
      ))}
    </div>
  );
}
