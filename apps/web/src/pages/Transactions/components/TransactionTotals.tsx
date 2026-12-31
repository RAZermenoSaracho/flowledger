import { useQuery } from "@tanstack/react-query";
import { RateNotice } from "../../../components/RateNotice";
import { getTransactionsSummary } from "../../../services/transactions.client";
import { formatMoney } from "../../../utils/currency";
import type { WhereNode } from "../../../utils/searchDomain";

/**
 * Totals of every transaction matching the list's filters, not only the page shown: the original amounts per currency and,
 * when they are not all in the preferred one, their converted total.
 */
export function TransactionTotals({ where }: { where?: WhereNode }) {
  const summary = useQuery({
    queryKey: ["transactions", "summary", where],
    queryFn: () => getTransactionsSummary({ where })
  });
  const data = summary.data;

  if (summary.error) {
    return (
      <p role="alert" className="text-sm text-coral dark:text-orange-300">
        Totals are unavailable: {summary.error.message}
      </p>
    );
  }
  if (!data) return null;
  const converted = data.estimated || data.partial || data.byCurrency.some((row) => row.currency !== data.currency);

  return (
    <section aria-label="Totals of all matching transactions" className="grid min-w-0 gap-1 break-words text-sm">
      <h2 className="font-semibold">Totals of all matching transactions</h2>
      {data.byCurrency.length === 0 ? <p>No income or expenses to add up.</p> : null}
      <ul className="grid min-w-0 gap-1">
        {data.byCurrency.map((row) => (
          <li key={row.currency} className="flex min-w-0 flex-wrap gap-x-4">
            <strong>{row.currency}</strong>
            <span className="min-w-0 break-words">Income {formatMoney(row.income, row.currency)}</span>
            <span className="min-w-0 break-words">Expenses {formatMoney(row.expenses, row.currency)}</span>
          </li>
        ))}
      </ul>
      {converted ? (
        <p className="min-w-0 break-words">
          In {data.currency}
          {data.estimated ? " (estimated at current rates)" : ""}
          {data.partial ? " (partial)" : ""}: income {formatMoney(data.income, data.currency)}, expenses{" "}
          {formatMoney(data.expenses, data.currency)}
        </p>
      ) : null}
      <p className="text-xs text-slate-500 dark:text-slate-400">Full record amounts, before others' shares. Transfers, settlements and card credits are not counted.</p>
      <RateNotice notes={[data]} />
    </section>
  );
}
