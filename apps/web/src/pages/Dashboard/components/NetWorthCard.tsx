import type { UseQueryResult } from "@tanstack/react-query";
import type { FinancialOverview } from "@flowledger/shared";
import { Card } from "../../../components/Card";
import { formatMoney } from "../../../utils/currency";
import { formatValuationTime } from "../../../utils/dateTime";
import { DISCLOSURE_TEXT } from "../../../utils/financialDisclosures";

function NetWorth({ data }: { data: FinancialOverview }) {
  const { netWorth, currency } = data;
  if (netWorth.status === "error") {
    return <p className="mt-2 text-sm text-red-600 dark:text-red-400">Net worth could not be calculated.</p>;
  }
  // The past-month caveat belongs to the savings rate, which the Dashboard does not show.
  const disclosures = data.disclosures.filter((code) => code !== "past_month_current_rates");

  return (
    <>
      <p className="mt-2 whitespace-nowrap tabular-nums text-lg font-bold xl:text-xl">{formatMoney(netWorth.total, currency)}</p>
      {netWorth.partial ? (
        <p className="mt-1 text-sm font-medium text-amber-700 dark:text-amber-300">
          Partial total. Price unavailable: {netWorth.excluded.join(", ")}
        </p>
      ) : null}
      {netWorth.pricesAsOf ? (
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Prices as of {formatValuationTime(netWorth.pricesAsOf)}</p>
      ) : null}
      {netWorth.awaitingAcceptance > 0 ? (
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {netWorth.awaitingAcceptance} awaiting acceptance (not counted)
        </p>
      ) : null}
      {disclosures.length ? (
        <ul className="mt-2 list-disc pl-5 text-xs text-slate-500 dark:text-slate-400">
          {disclosures.map((code) => (
            <li key={code}>{DISCLOSURE_TEXT[code]}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** Dashboard card with the estimated net worth of the financial overview, including what makes it incomplete. */
export function NetWorthCard({ query }: { query: UseQueryResult<FinancialOverview> }) {
  return (
    <Card className="[overflow-wrap:anywhere]">
      <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Net worth (estimate)</p>
      <p className="text-xs text-slate-500 dark:text-slate-400">Based on balances and holdings</p>
      {query.isError ? (
        <p className="mt-2 text-sm text-red-600 dark:text-red-400">Net worth could not be loaded.</p>
      ) : query.data ? (
        <NetWorth data={query.data} />
      ) : (
        <p className="mt-2 text-sm">Loading...</p>
      )}
    </Card>
  );
}
