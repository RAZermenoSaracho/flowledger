import type { RecurringExpensesQuery, RecurringExpensesReport } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";
import { createDisplayConverter, type DisplayConverter } from "../../currencies/utils/displayConverter.js";
import { valueInCurrency } from "../../currencies/utils/valuation.js";
import { detectRecurringExpenses } from "../utils/recurringExpenses.js";
import { chargedAmount } from "./chargedAmount.service.js";
import { reportNotes, resolveReportCurrency } from "./read.service.js";
import { getOwnShares, shareAmounts, shareSelect } from "./shareOffsets.service.js";

// ponytail: bounds memory for one report; past this many expenses in a year the oldest are dropped and the report says `partial`; group in SQL if it's ever reached.
export const MAX_RECURRING_TRANSACTIONS = 20_000;

/**
 * Estimated monthly repeating expenses from the last 12 months of the user's history (see
 * {@link detectRecurringExpenses}); read only. Each charge is the user's personal net expense, as in the reports: their
 * own expenses less others' accepted shares, and the shares they accepted of others' expenses. Settlement records never
 * count. `monthlyEstimate` is in the requested or preferred currency, from the applied account amount where the reports
 * use it, else at current rates; an item without a rate stays listed with `inEstimate: false` and makes the report
 * `partial`, as does `truncated` history. `now` is injectable for tests.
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
  // Two days past `now` covers "today" in every zone; detection then drops later local dates.
  const where = { userId, isSettlement: false, date: { gte: since, lt: new Date(now.getTime() + 2 * 86_400_000) } };
  const converter = createDisplayConverter(currency);
  const fetched = await prisma.transaction.findMany({
    where: { ...where, type: "expense" },
    select: {
      name: true,
      amount: true,
      executionCurrency: true,
      accountAmount: true,
      deletedAccountCurrency: true,
      account: { select: { currency: true } },
      date: true,
      category: { select: { name: true } },
      ...shareSelect
    },
    orderBy: { date: "desc" },
    take: MAX_RECURRING_TRANSACTIONS + 1
  });
  const truncated = fetched.length > MAX_RECURRING_TRANSACTIONS;

  // Series are matched in the currency each expense was made in, so others' shares come off in that currency too.
  const inOwnCurrency = new Map<string, DisplayConverter>();
  const own = await Promise.all(
    fetched.slice(0, MAX_RECURRING_TRANSACTIONS).map(async (row) => {
      const matching = inOwnCurrency.get(row.executionCurrency) ?? createDisplayConverter(row.executionCurrency);
      inOwnCurrency.set(row.executionCurrency, matching);
      return {
        name: row.name,
        currency: row.executionCurrency,
        category: row.category?.name ?? null,
        date: row.date,
        amount: row.amount,
        net: row.amount.minus(await shareAmounts(row, matching)),
        value: async () => {
          const charged = chargedAmount(row, currency);
          const { value } = await converter.convert(charged.amount, charged.from);
          return value && value.minus(await shareAmounts(row, converter));
        }
      };
    })
  );

  // One record can give the user several allocations: together they are one charge. Shares of refunds are no charge.
  const shares = new Map<string, Awaited<ReturnType<typeof getOwnShares>>[number]>();
  for (const share of await getOwnShares({ ...where, type: "expense" }, converter)) {
    const key = `${share.record.sharedExpenseId}:${share.currency}`;
    const sum = shares.get(key);
    shares.set(key, sum ? { ...sum, categoryId: sum.categoryId ?? share.categoryId, shareAmount: sum.shareAmount.plus(share.shareAmount) } : share);
  }
  const charges = [...shares.values()];
  const categories = await prisma.category.findMany({
    // As in the category report: a Group the user left keeps its amounts but not its names.
    where: { id: { in: charges.flatMap((share) => share.categoryId ?? []) }, users: { some: { userId } } },
    select: { id: true, name: true }
  });
  const categoryName = new Map(categories.map((category) => [category.id, category.name]));
  const accepted = charges.map((share) => ({
    name: share.record.name,
    currency: share.currency,
    category: categoryName.get(share.categoryId!) ?? null,
    date: share.date!,
    amount: share.shareAmount,
    value: async () => (await converter.convert(share.shareAmount, share.currency)).value
  }));

  // The payer's series are found on the whole charge, so a month shared differently does not hide one.
  const series = detectRecurringExpenses(
    [...own, ...accepted].filter((charge) => charge.amount.gt(0)),
    timeZone,
    now
  ).filter((item) => item.amount.gt(0));

  const valued: { item: Omit<(typeof series)[number], "value">; value: Prisma.Decimal | null }[] = [];
  for (const { value: counted, ...item } of series) {
    const value = await counted!();
    // The converter returns same-currency amounts unrounded.
    valued.push({ item, value: value && valueInCurrency(value, 1, currency) });
  }
  valued.sort((a, b) => (b.value ?? new Prisma.Decimal(-1)).comparedTo(a.value ?? -1));

  const notes = await reportNotes(converter, { ...where, type: "expense" });
  // A share left out while netting a charge in its own currency is missing from the figures too.
  const all = [notes, ...[...inOwnCurrency.values()].map((matching) => matching.notes())];
  return {
    ...notes,
    excluded: [...new Set(all.flatMap((note) => note.excluded))].sort(),
    disclosures: [...new Set(all.flatMap((note) => note.disclosures))],
    currency,
    monthlyEstimate: Prisma.Decimal.sum(0, ...valued.flatMap(({ value }) => value ?? [])).toNumber(),
    partial: truncated || all.some((note) => note.partial),
    truncated,
    items: valued.map(({ item, value }) => ({ ...item, amount: item.amount.toNumber(), inEstimate: value !== null }))
  };
}
