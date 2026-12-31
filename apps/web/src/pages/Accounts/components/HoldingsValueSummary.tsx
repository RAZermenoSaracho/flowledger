import type { HoldingsValuation } from "@flowledger/shared";
import { OutdatedNotice } from "../../../components/RateNotice";
import { formatMoney } from "../../../utils/currency";

/**
 * Account header figure for an investment or crypto account: the one "Total value" (the sum of its holdings in the
 * account currency: cash plus holdings) and the cash in it, with a subtle note when it is partial (some holdings
 * have no value yet), empty (no holdings) or the cash is negative.
 */
export function HoldingsValueSummary({
  valuation
}: {
  valuation: HoldingsValuation;
}) {
  return (
    <dl className="text-sm">
      <dt className="text-slate-500 dark:text-slate-400">Total value</dt>
      <dd className="font-semibold">
        {formatMoney(valuation.value, valuation.currency)}
      </dd>
      <dt className="mt-1 text-slate-500 dark:text-slate-400">Cash</dt>
      <dd className={`break-all font-semibold ${valuation.cash.startsWith("-") ? "text-coral dark:text-orange-300" : ""}`}>
        {formatMoney(valuation.cash, valuation.currency)}
      </dd>
      {valuation.cash.startsWith("-") ? (
        <dd className="text-xs text-coral dark:text-orange-300">
          Negative cash. Check for a missing deposit or a wrong initial balance.
        </dd>
      ) : null}
      {valuation.status === "partial" ? (
        <dd className="text-xs text-slate-500 dark:text-slate-400">
          Partial &mdash; {valuation.missingCount}{" "}
          {valuation.missingCount === 1 ? "holding" : "holdings"} without a
          value
        </dd>
      ) : null}
      {valuation.outdatedAsOf ? (
        <dd className="mt-1">
          <OutdatedNotice asOf={valuation.outdatedAsOf} />
        </dd>
      ) : null}
      {valuation.status === "empty" ? (
        <dd className="text-xs text-slate-500 dark:text-slate-400">
          No holdings yet
        </dd>
      ) : null}
    </dl>
  );
}
