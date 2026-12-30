import type { RecurringExpensesQuery, RecurringExpensesReport } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";
import { createDisplayConverter } from "../../currencies/utils/displayConverter.js";
import { valueInCurrency } from "../../currencies/utils/valuation.js";
import { detectRecurringExpenses } from "../utils/recurringExpenses.js";
import { resolveReportCurrency } from "./read.service.js";

// ponytail: bounds memory for one report; past this many expenses in a year the oldest are dropped and the report says `partial`; group in SQL if it's ever reached.
export const MAX_RECURRING_TRANSACTIONS = 20_000;

/**
 * Estimated monthly repeating expenses from the last 12 months of the user's history (see
 * {@link detectRecurringExpenses}); read only. Amounts are full charges, shared expenses included. `monthlyEstimate` is in
 * the requested or preferred currency at current rates; an item without a rate stays listed with `inEstimate: false` and
 * makes the report `partial`, as does `truncated` history. `now` is injectable for tests.
 */
export async function getRecurringExpensesReport(
  userId: string,
  query: RecurringExpensesQuery,
  now = new Date()
): Promise<RecurringExpensesReport> {
  const currency = await resolveReportCurrency(userId, query);
  const timeZone = await resolveEffectiveTimeZone(userId, query.timeZone);
  const since = new Date(now);
  since.setUTCFullYear(since.getUTCFullYear() - 1);
  const fetched = await prisma.transaction.findMany({
    // Two days past `now` covers "today" in every zone; detection then drops later local dates.
    where: { userId, type: "expense", isSettlement: false, date: { gte: since, lt: new Date(now.getTime() + 2 * 86_400_000) } },
    select: {
      name: true,
      amount: true,
      executionCurrency: true,
      date: true,
      category: { select: { name: true } }
    },
    orderBy: { date: "desc" },
    take: MAX_RECURRING_TRANSACTIONS + 1
  });
  const truncated = fetched.length > MAX_RECURRING_TRANSACTIONS;

  const series = detectRecurringExpenses(
    fetched.slice(0, MAX_RECURRING_TRANSACTIONS).map((row) => ({
      name: row.name,
      currency: row.executionCurrency,
      category: row.category?.name ?? null,
      date: row.date,
      amount: row.amount
    })),
    timeZone,
    now
  );

  const converter = createDisplayConverter(currency);
  const valued: { item: (typeof series)[number]; value: Prisma.Decimal | null }[] = [];
  for (const item of series) {
    const { value } = await converter.convert(item.amount, item.currency);
    // The converter returns same-currency amounts unrounded.
    valued.push({ item, value: value && valueInCurrency(value, 1, currency) });
  }
  valued.sort((a, b) => (b.value ?? new Prisma.Decimal(-1)).comparedTo(a.value ?? -1));

  const notes = converter.notes();
  return {
    ...notes,
    currency,
    monthlyEstimate: Prisma.Decimal.sum(0, ...valued.flatMap(({ value }) => value ?? [])).toNumber(),
    partial: truncated || notes.partial,
    truncated,
    items: valued.map(({ item, value }) => ({ ...item, amount: item.amount.toNumber(), inEstimate: value !== null }))
  };
}
