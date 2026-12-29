import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { routes } from "../constants/routes";
import { getCategoryRecords, type ReportQuery } from "../services/reports.client";
import type { CategoryRecord, CategoryRecords } from "../types/reports.types";
import { formatMoney } from "../utils/currency";
import { formatTransactionDate } from "../utils/dateTime";
import { Button } from "./Button";
import { RateNotice } from "./RateNotice";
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
  const asOf = row.rateAsOf ? `as of ${new Date(row.rateAsOf).toLocaleDateString()}` : "date unknown";
  return `${row.outdated ? "Outdated rate" : "Rate"} ${row.rate}, ${asOf}`;
}

/** A figure that is never shown as zero for amounts that have no rate. */
function figure(value: string | null, partial: boolean, currency: string) {
  if (value === null) return "Unknown";
  return `${formatMoney(value, currency)}${partial ? " (incomplete)" : ""}`;
}

/**
 * "Show records" under a category's net expense: loads, on demand, the four lines that add up to it, each expanding to
 * its own records. Subtotals always cover every record; rows load a page at a time.
 */
export function ShowRecords({
  label,
  query,
  scope
}: {
  label: string;
  query: ReportQuery & { categoryId?: string };
  /** The query key of the page's own total, so the total and its records are always refreshed together. */
  scope: "category-budgets" | "category-report";
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [limits, setLimits] = useState<Partial<Record<CategoryRecords["lines"][number]["key"], number>>>({});
  const limit = Math.max(PAGE, ...Object.values(limits));
  // The page's own queries only: the records are fetched by this action anyway.
  const refreshTotal = () => queryClient.invalidateQueries({ queryKey: [scope], predicate: (q) => q.queryKey[1] !== "records" });
  const records = useQuery({
    queryKey: [scope, "records", query, limit],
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
        onClick={() => {
          setOpen(!open);
          if (!open) void refreshTotal();
        }}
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
          {data.lines.map((line) => {
            const rows = line.rows.slice(0, limits[line.key] ?? PAGE);
            return (
            <details key={line.key} className="min-w-0 rounded-md border border-slate-200 p-2 dark:border-slate-700">
              <summary className="cursor-pointer break-words">
                {LINE_LABELS[line.key]}: <strong>{figure(line.subtotal, line.partial, data.currency)}</strong>
              </summary>
              <div className="mt-2 min-w-0 break-words">
                <RelatedList
                  title={LINE_LABELS[line.key]}
                  tableFrom="xl"
                  rows={rows}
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
                        {rows.length} of {line.count}
                        {rows.some((row) => row.currency !== data.currency)
                          ? ". The subtotal is converted once per currency; rows may differ from it by rounding."
                          : ""}
                      </span>
                      {rows.length < line.count ? (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            setLimits({ ...limits, [line.key]: (limits[line.key] ?? PAGE) + PAGE });
                            void refreshTotal();
                          }}
                        >
                          Show more
                        </Button>
                      ) : null}
                    </div>
                  }
                />
              </div>
            </details>
            );
          })}
          <p className="break-words font-semibold">Total: {figure(data.total, data.partial, data.currency)}</p>
          <RateNotice notes={[data]} />
        </div>
      )}
    </div>
  );
}
