import type { CategoryRecordsQuery } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { createDisplayConverter, type DisplayConverter } from "../../currencies/utils/displayConverter.js";
import { baseReportWhere, offsetReportWhere } from "../utils/reportFilters.js";
import { chargedAmount } from "./chargedAmount.service.js";
import { reportNotes, resolveReportCurrency, withEffectiveTimeZone } from "./read.service.js";
import { getShareEntries } from "./shareOffsets.service.js";

const DEFAULT_LIMIT = 20;

const recordSelect = {
  id: true,
  name: true,
  date: true,
  amount: true,
  executionCurrency: true,
  accountAmount: true,
  deletedAccountCurrency: true,
  account: { select: { currency: true } }
} satisfies Prisma.TransactionSelect;

/** One record before conversion: what was entered, and the signed amount the category counts, in `from`. */
type Entry = {
  id: string;
  name: string;
  /** `null` for a share whose removed record never stored its date. */
  date: Date | null;
  amount: Prisma.Decimal;
  currency: string;
  counted: Prisma.Decimal;
  from: string;
  transactionId?: string;
  sharedExpenseId?: string;
};

/**
 * One line of the breakdown. The subtotal sums the rows per currency and converts each sum once, as the report does, so
 * rows converted one by one may differ from it by rounding. A sum with no rate is never counted as zero: the line is
 * `partial`, and its `subtotal` is `null` when nothing in it could be converted.
 */
async function line(key: "expenses" | "refunds" | "othersShares" | "ownShares", entries: Entry[], converter: DisplayConverter, limit: number) {
  const sums = new Map<string, Prisma.Decimal>();
  for (const { from, counted } of entries) sums.set(from, (sums.get(from) ?? new Prisma.Decimal(0)).plus(counted));
  let known = new Prisma.Decimal(0);
  let missing = 0;
  for (const [from, sum] of sums) {
    const { value } = await converter.convert(sum, from);
    if (value) known = known.plus(value);
    else missing += 1;
  }
  const partial = missing > 0;
  const subtotal = partial && missing === sums.size ? null : known;

  const rows = await Promise.all(
    [...entries]
      .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0) || a.id.localeCompare(b.id))
      .slice(0, limit)
      .map(async ({ counted, from, amount, ...entry }) => {
        const converted = await converter.convert(counted, from);
        return {
          ...entry,
          amount: amount.toFixed(),
          counted: converted.value?.toFixed() ?? null,
          // The exact amount the account was charged replaces a market rate.
          applied: from !== entry.currency && from === converter.currency,
          rate: converted.rate === undefined ? null : new Prisma.Decimal(converted.rate).toFixed(),
          rateAsOf: converted.asOf ?? null,
          outdated: converted.status === "outdated"
        };
      })
  );
  return { key, subtotal, partial, count: entries.length, rows };
}

/**
 * The records behind one expense category's net figure in the category report and budgets: own expenses, less refunds
 * and others' accepted shares, plus the user's accepted shares. The four signed subtotals add up to `total` exactly.
 * Without `categoryId` it explains Uncategorized. `limit` caps the rows of each line, never its subtotal or `count`.
 */
export async function getCategoryRecords(userId: string, requested: CategoryRecordsQuery) {
  const { categoryId: requestedCategory, categoryIds: _ignored, limit = DEFAULT_LIMIT, ...rest } = requested;
  const categoryId = requestedCategory ?? null;
  const filters = await withEffectiveTimeZone(userId, rest);
  const converter = createDisplayConverter(await resolveReportCurrency(userId, filters));
  const where = { ...baseReportWhere(userId, filters), categoryId };

  const [expenses, refunds, shares] = await Promise.all([
    prisma.transaction.findMany({ where: { ...where, type: "expense" }, select: recordSelect }),
    categoryId
      ? prisma.transaction.findMany({
          where: { ...offsetReportWhere(userId, filters), expenseOffsetCategoryId: categoryId },
          select: recordSelect
        })
      : [],
    getShareEntries(where, converter)
  ]);

  const fromRecords = (records: typeof expenses, sign: 1 | -1): Entry[] =>
    records.map((record) => {
      const charged = chargedAmount(record, converter.currency);
      return {
        id: record.id,
        transactionId: record.id,
        name: record.name,
        date: record.date,
        amount: record.amount,
        currency: record.executionCurrency,
        counted: charged.amount.times(sign),
        from: charged.from
      };
    });
  const fromShares = (own: boolean): Entry[] =>
    shares
      .filter((share) => share.own === own && share.type === "expense")
      .map((share) => ({ ...share.record, counted: own ? share.shareAmount : share.shareAmount.negated(), from: share.currency }));

  const lines = [
    await line("expenses", fromRecords(expenses, 1), converter, limit),
    await line("refunds", fromRecords(refunds, -1), converter, limit),
    await line("othersShares", fromShares(false), converter, limit),
    await line("ownShares", fromShares(true), converter, limit)
  ];
  const total = lines.reduce((sum, { subtotal }) => sum.plus(subtotal ?? 0), new Prisma.Decimal(0));
  // With nothing converted at all there is no known part to show.
  const unknown = lines.some((item) => item.partial) && lines.every((item) => item.subtotal === null || item.count === 0);

  return {
    categoryId,
    currency: converter.currency,
    total: unknown ? null : total.toFixed(),
    lines: lines.map((item) => ({ ...item, subtotal: item.subtotal?.toFixed() ?? null })),
    // The same caveat as the report and the budget it explains, for this category's own records and refunds.
    ...(await reportNotes(converter, {
      AND: [baseReportWhere(userId, filters), categoryId ? { OR: [{ categoryId }, { expenseOffsetCategoryId: categoryId }] } : { categoryId }]
    }))
  };
}
