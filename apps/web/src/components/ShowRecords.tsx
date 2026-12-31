import { useState, type ReactNode } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { routes } from "../constants/routes";
import { getAccountBreakdown, getCategoryRecords, type CategoryRecordsRequest } from "../services/reports.client";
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
  income: "Your income",
  refunds: "Refunds",
  incomeRefunds: "Refunds, counted against expenses",
  othersShares: "Others' accepted shares",
  ownShares: "Shares you accepted",
  otherMembers: "Other members' records",
  opening: "Opening balance",
  moneyIn: "Money in",
  moneyOut: "Money out",
  transfersIn: "Transfers in",
  transfersOut: "Transfers out",
  trades: "Investment trades",
  settlements: "Settlements"
};

const SCOPE_LABELS = {
  you: "Counts only your records and shares.",
  group: "Counts the whole group. Only your own records can be opened.",
  account: "Every record of this account, in its currency."
};

/** One holding's quantity, price and rate, up to its value; an unknown value says why, never zero. */
function HoldingLine({ holding, currency }: { holding: NonNullable<CategoryRecords["holdings"]>[number]; currency: string }) {
  const price = holding.unitPrice && holding.priceCurrency ? formatMoney(holding.unitPrice, holding.priceCurrency) : null;
  const rate = holding.rate ? `, ${rateText({ ...holding, outdated: Boolean(holding.rateAsOf) })}` : "";
  const priced = holding.pricedAt ? `, priced ${new Date(holding.pricedAt).toLocaleDateString()}` : "";
  return (
    <li className="min-w-0 break-words">
      {holding.label}: {holding.quantity}
      {price ? ` × ${price}${priced}${rate}` : ""} ={" "}
      <strong>{holding.value === null ? `Unknown (${holding.missingReason?.replaceAll("_", " ")})` : formatMoney(holding.value, currency)}</strong>
      {holding.outdated ? " · Outdated price" : ""}
    </li>
  );
}

/** How many records are left out of an amount for want of an applied amount. */
const notCounted = (count: number) => `${count} ${count === 1 ? "record" : "records"} not counted: no account amount`;

/** The difference left by showing each amount rounded, so what is listed adds up exactly. */
function Rounding({ value, currency }: { value: string; currency: string }) {
  return Number(value) ? <p className="text-slate-500 dark:text-slate-400">Rounding: {formatMoney(value, currency)}</p> : null;
}

/** A conversion's rate and how current it is. */
function rateText({ rate, rateAsOf, outdated }: { rate: string | null; rateAsOf: string | null; outdated: boolean }) {
  if (!rate) return "rate unknown";
  const asOf = rateAsOf ? `as of ${new Date(rateAsOf).toLocaleDateString()}` : "date unknown";
  return `${outdated ? "outdated rate" : "rate"} ${rate}, ${asOf}`;
}

/** What a row's summed amount is worth on its own, or why it says nothing more. */
function conversionNote(row: CategoryRecord, currency: string) {
  // The row's own note says why its amount is unknown.
  if (row.summed === null) return null;
  if (row.counted === null) return "No exchange rate: not included";
  if (row.applied) return "Amount applied to your account";
  if (row.from === currency) return null;
  return `Approximately ${formatMoney(row.counted, currency)}`;
}

/** Each currency's exact sum and its single conversion, which are what the subtotal adds up. */
function CurrencySubtotals({ line, currency }: { line: CategoryRecords["lines"][number]; currency: string }) {
  if (line.currencies.every((sum) => sum.currency === currency)) return null;
  return (
    <ul className="mb-2 grid gap-1">
      {line.currencies.map((sum) => (
        <li key={sum.currency} className="break-words">
          {formatMoney(sum.amount, sum.currency)}
          {sum.currency === currency ? "" : sum.converted === null ? ": no exchange rate, not included" : ` at ${rateText(sum)} = ${formatMoney(sum.converted, currency)}`}
        </li>
      ))}
    </ul>
  );
}

/**
 * "How is this calculated?" under a category figure: loads, on demand, the lines that add up to it, each expanding to its
 * own records. Subtotals always cover every record; rows load a page at a time.
 */
export function ShowRecords({
  label,
  query,
  scope,
  view,
  onViewChange,
  openingNote
}: {
  label: string;
  query: CategoryRecordsRequest | { accountId: string };
  /** The query key of the page's own total, so the total and its records are always refreshed together. */
  scope: "category-budgets" | "category-report" | "accounts";
  /** Given with `onViewChange`, the page keeps what is open; otherwise the panel does. */
  view?: RecordsView;
  onViewChange?: (view: RecordsView) => void;
  /** Said under an account's opening balance line, such as where its changes are listed. */
  openingNote?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const [own, setOwn] = useState(CLOSED);
  const { open, limits, lines: openLines } = view ?? own;
  const change = (next: Partial<RecordsView>) => (onViewChange ?? setOwn)({ open, limits, lines: openLines, ...next });
  const toggle = (key: RecordsView["lines"][number], isOpen: boolean) => {
    if (isOpen !== openLines.includes(key)) change({ lines: isOpen ? [...openLines, key] : openLines.filter((other) => other !== key) });
  };
  // A record's Back link returns here, with this page's history state.
  const linkState = { from: location.pathname, list: ownedState(location.state), owner: historyOwner() };
  const limit = Math.max(PAGE, ...Object.values(limits));
  // The page's own queries only: the records are fetched by this action anyway.
  const refreshTotal = () => queryClient.invalidateQueries({ queryKey: [scope], predicate: (q) => q.queryKey[1] !== "records" });
  const records = useQuery({
    queryKey: [scope, "records", query, limit],
    queryFn: () => ("accountId" in query ? getAccountBreakdown(query.accountId, limit) : getCategoryRecords({ ...query, limit })),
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
        aria-label={open ? `Hide how ${label} is calculated` : `How is ${label} calculated?`}
        onClick={() => {
          change({ open: !open });
          if (!open) void refreshTotal();
        }}
      >
        {open ? "Hide calculation" : "How is this calculated?"}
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
          <p className="text-xs text-slate-500 dark:text-slate-400">{SCOPE_LABELS[data.scope]}</p>
          {data.lines.map((line) => {
            if (line.count === null) {
              return (
                <div key={line.key} className="min-w-0 break-words p-2">
                  <p>
                    {LINE_LABELS[line.key]}: <strong className="inline-block max-w-full">{formatKnownMoney(line.subtotal, data.currency, line.partial)}</strong>
                  </p>
                  {line.key === "opening" ? openingNote : null}
                </div>
              );
            }
            const rows = line.rows.slice(0, limits[line.key] ?? PAGE);
            return (
            <details
              key={line.key}
              className="min-w-0 rounded-md border border-slate-200 p-2 dark:border-slate-700"
              open={openLines.includes(line.key)}
              onToggle={(event) => toggle(line.key, event.currentTarget.open)}
            >
              <summary className="cursor-pointer break-words">
                {LINE_LABELS[line.key]}: <strong className="inline-block max-w-full">{formatKnownMoney(line.subtotal, data.currency, line.partial)}</strong>
                {line.uncounted ? ` · ${notCounted(line.uncounted)}` : ""}
              </summary>
              <div className="mt-2 min-w-0 break-words">
                {line.key === "othersShares" || line.key === "ownShares" ? (
                  <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">Records open in full; only the share is counted here.</p>
                ) : null}
                <CurrencySubtotals line={line} currency={data.currency} />
                <Rounding value={line.rounding} currency={data.currency} />
                <RelatedList
                  title={LINE_LABELS[line.key]}
                  // Also shown inside a card column, too narrow for a table at any viewport.
                  tableFrom="never"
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
                    { key: "date", header: "Date", cell: (row) => (row.date ? formatTransactionDate({ date: row.date }) : "Unknown date") },
                    { key: "amount", header: "Original", align: "right", cell: (row) => formatMoney(row.amount, row.currency) },
                    {
                      key: "counted",
                      header: "Summed",
                      align: "right",
                      cell: (row) => (
                        <>
                          {row.summed === null ? "Unknown" : formatMoney(row.summed, row.from)}
                          <span className="block text-xs text-slate-500 dark:text-slate-400">{[conversionNote(row, data.currency), row.note].filter(Boolean).join(". ")}</span>
                        </>
                      )
                    }
                  ]}
                  footer={
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        {rows.length} of {line.count}
                      </span>
                      {rows.length < line.count! ? (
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
          {data.holdings ? (
            <>
              <Rounding value={data.cashRounding ?? "0"} currency={data.currency} />
              <p className="break-words p-2">
                Cash: <strong>{formatMoney(data.cash ?? "0", data.currency)}</strong>
              </p>
              <ul className="grid min-w-0 gap-1 p-2">
                {data.holdings.map((holding) => (
                  <HoldingLine key={holding.id} holding={holding} currency={data.currency} />
                ))}
              </ul>
            </>
          ) : null}
          <Rounding value={data.rounding} currency={data.currency} />
          <p className="break-words font-semibold">Total: {formatKnownMoney(data.total, data.currency, data.partial)}</p>
          {data.uncounted ? <p className="break-words text-coral dark:text-orange-300">{notCounted(data.uncounted)}</p> : null}
          {data.settlements.count ? (
            <details
              className="min-w-0 rounded-md border border-slate-200 p-2 dark:border-slate-700"
              open={openLines.includes("settlements")}
              onToggle={(event) => toggle("settlements", event.currentTarget.open)}
            >
              <summary className="cursor-pointer break-words">Settlement, not counted: {data.settlements.count}</summary>
              <ul className="mt-2 grid min-w-0 gap-1">
                {data.settlements.rows.slice(0, limits.settlements ?? PAGE).map((row) => (
                  <li key={row.transactionId} className="min-w-0 break-words">
                    <Link className="font-semibold text-pine underline dark:text-emerald-300" to={routes.transaction(row.transactionId)} state={linkState}>
                      {row.name}
                    </Link>{" "}
                    · {formatTransactionDate(row)} · {formatMoney(row.amount, row.currency)}
                  </li>
                ))}
              </ul>
              {(limits.settlements ?? PAGE) < data.settlements.count ? (
                <Button type="button" variant="secondary" onClick={() => change({ limits: { ...limits, settlements: (limits.settlements ?? PAGE) + PAGE } })}>
                  Show more
                </Button>
              ) : null}
            </details>
          ) : null}
          <RateNotice notes={[data]} />
        </div>
      )}
    </div>
  );
}
