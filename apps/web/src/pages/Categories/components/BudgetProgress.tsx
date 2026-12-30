import type { BudgetFigures } from "../../../types/categories.types";
import { formatKnownMoney, formatMoney } from "../../../utils/currency";

/**
 * Spent against a monthly limit: a bar plus the same facts in words, so neither over-budget nor partial depends on color.
 * `label` names the budget for the bar's accessible name ("<label> used").
 */
export function BudgetProgress({ label, figures }: { label: string; figures: BudgetFigures }) {
  const { currency, limit, spent, remaining, percent, note } = figures;
  const over = remaining?.startsWith("-") ?? false;

  return (
    <div className="mt-2 grid gap-1 break-words text-sm">
      <p>
        {formatKnownMoney(spent, currency)} of {formatMoney(limit, currency)} this month
        {percent === undefined || percent === null ? "" : ` (${percent}%)`}
      </p>
      {remaining === null ? null : (
        <>
          <progress
            className={`h-2 w-full ${over ? "accent-red-600" : "accent-emerald-700"}`}
            max={100}
            value={Math.min(Math.max((Number(spent) / Number(limit)) * 100, 0), 100)}
            aria-label={`${label} used`}
          />
          <p className={over ? "font-semibold text-red-700 dark:text-red-400" : "text-slate-500 dark:text-slate-400"}>
            {over
              ? `Over budget by ${formatMoney(remaining!.slice(1), currency)}`
              : `${formatMoney(remaining!, currency)} remaining`}
          </p>
        </>
      )}
      {note ? <p className="text-amber-700 dark:text-amber-400">{note}</p> : null}
    </div>
  );
}
