import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { routes } from "../constants/routes";
import { getCategoryRecords, type ReportQuery } from "../services/reports.client";
import type { CategoryRecord, CategoryRecords } from "../types/reports.types";
import { formatMoney } from "../utils/currency";
import { formatTransactionDate } from "../utils/dateTime";
import { Button } from "./Button";
import { RelatedList } from "./RelatedList";

const PAGE = 20;

const LINE_LABELS: Record<CategoryRecords["lines"][number]["key"], string> = {
  expenses: "Your expenses",
  refunds: "Refunds",
  othersShares: "Others' accepted shares",
  ownShares: "Shares you accepted"
};

/** How a row's counted amount was reached, or that it cannot be. */
function conversionNote(row: CategoryRecord, currency: string) {
  if (row.counted === null) return "No exchange rate: not included";
  if (row.applied) return "Amount applied to your account";
  if (row.currency === currency) return null;
  if (!row.rate) return "Rate unknown";
  return `Rate ${row.rate}, ${row.rateAsOf ? `as of ${new Date(row.rateAsOf).toLocaleDateString()}` : "date unknown"}`;
}

/**
 * "Show records" under a category's net expense: loads, on demand, the four lines that add up to it, each expanding to
 * its own records. Subtotals always cover every record; rows load a page at a time.
 */
export function ShowRecords({ label, query }: { label: string; query: ReportQuery & { categoryId?: string } }) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const records = useQuery({
    queryKey: ["category-records", query, limit],
    queryFn: () => getCategoryRecords({ ...query, limit }),
    enabled: open,
    placeholderData: keepPreviousData
  });
  const data = records.data;

  return (
    <div className="min-w-0">
      <Button
        type="button"
        variant="secondary"
        aria-expanded={open}
        aria-label={`${open ? "Hide" : "Show"} records for ${label}`}
        onClick={() => setOpen(!open)}
      >
        {open ? "Hide records" : "Show records"}
      </Button>
      {!open ? null : records.error ? (
        <p role="alert" className="mt-2 text-sm text-coral dark:text-orange-300">
          {records.error.message}
        </p>
      ) : !data ? (
        <p role="status" className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          Loading...
        </p>
      ) : (
        <div className="mt-2 grid min-w-0 gap-2 text-sm">
          {data.lines.map((line) => (
            <details key={line.key} className="min-w-0 rounded-md border border-slate-200 p-2 dark:border-slate-700">
              <summary className="cursor-pointer break-words">
                {LINE_LABELS[line.key]}: <strong>{formatMoney(line.subtotal, data.currency)}</strong>
              </summary>
              <div className="mt-2 min-w-0 break-words">
                <RelatedList
                  title={LINE_LABELS[line.key]}
                  tableFrom="xl"
                  rows={line.rows}
                  rowKey={(row) => row.id}
                  emptyText="No records."
                  columns={[
                    {
                      key: "name",
                      header: "Name",
                      cell: (row) => (
                        <Link
                          className="font-semibold text-pine underline dark:text-emerald-300"
                          to={row.transactionId ? routes.transaction(row.transactionId) : routes.sharedExpense(row.sharedExpenseId!)}
                        >
                          {row.name}
                        </Link>
                      )
                    },
                    { key: "date", header: "Date", cell: (row) => formatTransactionDate(row) },
                    { key: "amount", header: "Original", align: "right", cell: (row) => formatMoney(row.amount, row.currency) },
                    {
                      key: "counted",
                      header: "Counted",
                      align: "right",
                      cell: (row) => (
                        <>
                          {row.counted === null ? "Unknown" : formatMoney(row.counted, data.currency)}
                          <span className="block text-xs text-slate-500 dark:text-slate-400">{conversionNote(row, data.currency)}</span>
                        </>
                      )
                    }
                  ]}
                  footer={
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        {line.rows.length} of {line.count}
                        {line.rows.some((row) => row.currency !== data.currency)
                          ? ". The subtotal is converted once per currency; rows may differ from it by rounding."
                          : ""}
                      </span>
                      {line.rows.length < line.count ? (
                        <Button type="button" variant="secondary" onClick={() => setLimit(limit + PAGE)}>
                          Show more
                        </Button>
                      ) : null}
                    </div>
                  }
                />
              </div>
            </details>
          ))}
          <p className="break-words font-semibold">Total: {formatMoney(data.total, data.currency)}</p>
          {data.partial ? <p>Partial figure: amounts without an exchange rate are not included.</p> : null}
        </div>
      )}
    </div>
  );
}
