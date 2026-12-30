import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { routes } from "../constants/routes";
import { getCategoryRecords, type ReportQuery } from "../services/reports.client";
import type { CategoryRecord, CategoryRecords, RecordsView } from "../types/reports.types";
import { formatKnownMoney, formatMoney } from "../utils/currency";
import { formatTransactionDate } from "../utils/dateTime";
import { historyOwner, ownedState } from "../utils/recordPager";
import { Button } from "./Button";
import { RateNotice } from "./RateNotice";
import { RelatedList } from "./RelatedList";

const PAGE = 20;
const CLOSED: RecordsView = { open: false, limits: {}, lines: [] };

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

/**
 * "Show records" under a category's net expense: loads, on demand, the four lines that add up to it, each expanding to
 * its own records. Subtotals always cover every record; rows load a page at a time.
 */
export function ShowRecords({
  label,
  query,
  scope,
  view,
  onViewChange
}: {
  label: string;
  query: ReportQuery & { categoryId?: string };
  /** The query key of the page's own total, so the total and its records are always refreshed together. */
  scope: "category-budgets" | "category-report";
  /** Given with `onViewChange`, the page keeps what is open; otherwise the panel does. */
  view?: RecordsView;
  onViewChange?: (view: RecordsView) => void;
}) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const [own, setOwn] = useState(CLOSED);
  const { open, limits, lines: openLines } = view ?? own;
  const change = (next: Partial<RecordsView>) => (onViewChange ?? setOwn)({ open, limits, lines: openLines, ...next });
  // A record's Back link returns here, with this page's history state.
  const linkState = { from: location.pathname, list: ownedState(location.state), owner: historyOwner() };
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
          change({ open: !open });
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
            <details
              key={line.key}
              className="min-w-0 rounded-md border border-slate-200 p-2 dark:border-slate-700"
              open={openLines.includes(line.key)}
              onToggle={(event) => {
                const isOpen = event.currentTarget.open;
                if (isOpen === openLines.includes(line.key)) return;
                change({ lines: isOpen ? [...openLines, line.key] : openLines.filter((key) => key !== line.key) });
              }}
            >
              <summary className="cursor-pointer break-words">
                {LINE_LABELS[line.key]}: <strong>{formatKnownMoney(line.subtotal, data.currency, line.partial)}</strong>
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
                          state={linkState}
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
                            change({ limits: { ...limits, [line.key]: (limits[line.key] ?? PAGE) + PAGE } });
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
          <p className="break-words font-semibold">Total: {formatKnownMoney(data.total, data.currency, data.partial)}</p>
          <RateNotice notes={[data]} />
        </div>
      )}
    </div>
  );
}
