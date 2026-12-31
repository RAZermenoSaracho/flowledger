import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Card } from "../../../components/Card";
import { routes } from "../../../constants/routes";
import * as reportsClient from "../../../services/reports.client";
import { formatMoney } from "../../../utils/currency";
import { formatValuationTime } from "../../../utils/dateTime";
import { HOLDING_KIND_LABELS } from "../../../utils/enumLabels";

const WARNING =
  "break-words rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100";

/** Current value of investment and crypto cash and holdings per asset kind. Only the currency applies; the page's other filters do not. */
export function AssetAllocationSection({ currency }: { currency: string }) {
  const { data, isError } = useQuery({
    queryKey: ["asset-allocation", currency],
    queryFn: () => reportsClient.getAssetAllocationReport(currency)
  });

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="min-w-0 text-lg font-semibold">Holdings and cash, current estimate</h2>
        {data && data.rows.length > 0 ? (
          <span className="min-w-0 break-all text-right text-sm font-semibold text-slate-600 dark:text-slate-300">
            {formatMoney(data.total, data.currency)}
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Investment and crypto accounts by asset kind, their cash included, at the latest stored or entered prices. Other
        account balances are not included, and the date, group and category filters do not apply.{" "}
        <Link className="underline" to={routes.accounts}>
          Check prices in Accounts
        </Link>
      </p>

      <div className="mt-4 grid min-w-0 gap-3">
        {isError ? (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            The holdings report could not be loaded.
          </p>
        ) : !data ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Loading…</p>
        ) : (
          <>
            {data.excluded.length > 0 ? (
              <p role="status" className={WARNING}>
                Partial total. Price unavailable: {data.excluded.join(", ")}
              </p>
            ) : null}
            {data.negativeCash.length > 0 ? (
              <p role="status" className={WARNING}>
                Partial total. Negative cash is not in these figures: {data.negativeCash.join(", ")}
              </p>
            ) : null}
            {data.stale.length > 0 ? (
              <p role="status" className={WARNING}>
                Price not current, the last one received is used:{" "}
                {data.stale
                  .map(({ name, asOf }) => (asOf ? `${name} (${formatValuationTime(asOf)})` : name))
                  .join(", ")}
              </p>
            ) : null}
            {data.rows.length > 0 ? (
              <ul className="grid min-w-0 gap-2">
                {data.rows.map((row) => (
                  <li key={row.kind} className="flex min-w-0 flex-wrap justify-between gap-x-3 text-sm">
                    <span className="text-slate-700 dark:text-slate-300">{HOLDING_KIND_LABELS[row.kind]}</span>
                    <span className="min-w-0 break-all text-right font-semibold">
                      <span>{formatMoney(row.value, data.currency)}</span>{" "}
                      <span className="text-slate-500 dark:text-slate-400">{row.percent === 0 && row.value > 0 ? "<1" : row.percent}%</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : data.partial ? null : (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No holdings or cash yet. Add them to an investment or crypto account.
              </p>
            )}
            {data.oldestPriceAt ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Oldest price used: {formatValuationTime(data.oldestPriceAt)}.
              </p>
            ) : null}
            {data.accountsWithoutHoldings.length > 0 ? (
              <p className="break-words text-xs text-slate-500 dark:text-slate-400">
                No holdings or cash recorded in: {data.accountsWithoutHoldings.join(", ")}.
              </p>
            ) : null}
          </>
        )}
      </div>
    </Card>
  );
}
