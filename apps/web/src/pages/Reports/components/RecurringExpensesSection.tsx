import { useQuery } from "@tanstack/react-query";
import { Card } from "../../../components/Card";
import * as reportsClient from "../../../services/reports.client";
import { formatMoney } from "../../../utils/currency";

const WARNING =
  "break-words rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100";

/** Expenses that look monthly, estimated from history. Only the currency applies; the page's other filters do not. */
export function RecurringExpensesSection({ currency }: { currency: string }) {
  const { data, isError } = useQuery({
    queryKey: ["recurring-expenses", currency],
    queryFn: () => reportsClient.getRecurringExpensesReport(currency)
  });
  const unconverted = data?.items.filter((item) => !item.inEstimate).map((item) => item.name) ?? [];

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="min-w-0 text-lg font-semibold">Likely monthly expenses</h2>
        {data && data.items.length > 0 ? (
          <span className="min-w-0 break-all text-right text-sm font-semibold text-slate-600 dark:text-slate-300">
            About {formatMoney(data.monthlyEstimate, data.currency)} per month
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Estimated from your history: the same name and currency at least 3 times, 25 to 35 days apart, within 10% of the
        latest charge, the newest in the last 45 days. It shows the latest charge, can list habits that are not
        subscriptions and can miss renamed, repriced or crowded-out ones (many other charges under the same name). Full amounts are shown, shared expenses included. The
        Gross/Net, date, group and category filters do not apply.
      </p>

      <div className="mt-4 grid min-w-0 gap-3">
        {isError ? (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            The monthly expenses could not be loaded.
          </p>
        ) : !data ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Loading…</p>
        ) : (
          <>
            {unconverted.length > 0 ? (
              <p role="status" className={WARNING}>
                Partial total: no exchange rate for {unconverted.join(", ")}. Not counted.
              </p>
            ) : null}
            {data.truncated ? (
              <p role="status" className={WARNING}>
                Partial data: too many expenses in the last year, so only the newest were read.
              </p>
            ) : null}
            {data.items.length > 0 ? (
              <ul className="grid min-w-0 gap-2">
                {data.items.map((item) => (
                  <li
                    key={`${item.name}-${item.currency}-${item.amount}`}
                    className="flex min-w-0 flex-wrap justify-between gap-x-3 text-sm"
                  >
                    <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                      <span className="font-medium text-slate-700 dark:text-slate-300">{item.name}</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">
                        {item.category ?? "Uncategorized"} · {item.occurrences} times · last {item.lastDate}
                      </span>
                    </span>
                    <span className="ml-auto min-w-0 break-all text-right font-semibold">
                      {formatMoney(item.amount, item.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">No monthly expenses found yet.</p>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
