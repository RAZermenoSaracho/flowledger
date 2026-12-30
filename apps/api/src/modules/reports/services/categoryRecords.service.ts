import { currencyFractionDigits, type CategoryRecordsQuery } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { createDisplayConverter, type DisplayConverter } from "../../currencies/utils/displayConverter.js";
import { baseReportWhere, dateRangeWhere, nonCardIncomeWhere, offsetReportWhere } from "../utils/reportFilters.js";
import { currentMonth, groupTimeZone } from "../../categories/services/budget.read.service.js";
import { notFound } from "../../../utils/httpError.js";
import { chargedAmount, hasUnknownAccountCurrency } from "./chargedAmount.service.js";
import { getGroupCategoryTotals, reportNotes, resolveReportCurrency, withEffectiveTimeZone } from "./read.service.js";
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

type LineKey = "expenses" | "income" | "refunds" | "incomeRefunds" | "othersShares" | "ownShares";

const zero = new Prisma.Decimal(0);

/** `value` at the precision it is shown with, halves away from zero as the web formats them. */
const shown = (value: Prisma.Decimal | null, currency: string) => (value ?? zero).toDecimalPlaces(currencyFractionDigits(currency));

/**
 * One line of the breakdown. The subtotal sums the rows per currency and converts each sum once, as the report does, so
 * rows converted one by one may differ from it by rounding. A sum with no rate is never counted as zero: the line is
 * `partial`, and its `subtotal` is `null` when nothing in it could be converted. `rounding` is what the shown amounts of
 * all its rows lack to add up to the shown subtotal.
 */
async function line(key: LineKey, entries: Entry[], converter: DisplayConverter, limit: number) {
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

  const all = await Promise.all(
    [...entries]
      .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0) || a.id.localeCompare(b.id))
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
  const listed = all.reduce((sum, row) => sum.plus(shown(row.counted === null ? null : new Prisma.Decimal(row.counted), converter.currency)), zero);
  const rounding = subtotal ? shown(subtotal, converter.currency).minus(listed) : zero;
  return { key, subtotal, partial, rounding, count: entries.length, rows: all.slice(0, limit) };
}

/** A line as it leaves; `count` is `null` for one whose records are not listed. */
type Line = { key: LineKey | "otherMembers"; subtotal: Prisma.Decimal | null; partial: boolean; rounding: Prisma.Decimal; count: number | null; rows: Awaited<ReturnType<typeof line>>["rows"] };

/** The response: exact decimal strings, and what the shown subtotals lack to add up to the shown total. */
function breakdown(categoryId: string | null, scope: "you" | "group", currency: string, total: Prisma.Decimal | null, lines: Line[]) {
  const listed = lines.reduce((sum, item) => sum.plus(shown(item.subtotal, currency)), zero);
  return {
    categoryId,
    scope,
    currency,
    total: total?.toFixed() ?? null,
    rounding: (total ? shown(total, currency).minus(listed) : zero).toFixed(),
    lines: lines.map((item) => ({ ...item, subtotal: item.subtotal?.toFixed() ?? null, rounding: item.rounding.toFixed() }))
  };
}

function fromRecords(records: Prisma.TransactionGetPayload<{ select: typeof recordSelect }>[], sign: 1 | -1, currency: string): Entry[] {
  return records.map((record) => {
    const charged = chargedAmount(record, currency);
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
}

/**
 * A group category's budget figure for a member: the viewer's own expenses and refunds, and everything else as one
 * amount with nothing that identifies a record, who made it or its currency. The total comes from the budget's own
 * calculation ({@link getGroupCategoryTotals}).
 */
async function groupCategoryRecords(userId: string, categoryId: string, limit: number) {
  const category = await prisma.category.findFirst({
    where: { id: categoryId, type: "expense", group: { members: { some: { userId } } } },
    select: { groupId: true, group: { select: { currency: true } } }
  });
  const currency = category?.group?.currency;
  if (!category?.groupId || !currency) throw notFound("Category");
  const { groupId } = category;
  const { filters } = currentMonth(await groupTimeZone(groupId));
  const date = dateRangeWhere(filters);
  const counted = { groupId, isSettlement: false, ...(date ? { date } : {}) };

  // Two converters: the group's one has seen other members' currencies, so only the viewer's names any.
  const own = createDisplayConverter(currency);
  const everyone = createDisplayConverter(currency);
  const gaps = { unconverted: new Set<string | null>(), outdated: new Set<string | null>() };
  const [totals, expenses, refunds, lost] = await Promise.all([
    getGroupCategoryTotals(userId, groupId, filters, everyone, gaps),
    prisma.transaction.findMany({ where: { ...counted, userId, type: "expense", categoryId }, select: recordSelect }),
    prisma.transaction.findMany({ where: { ...counted, userId, type: "income", expenseOffsetCategoryId: categoryId }, select: recordSelect }),
    hasUnknownAccountCurrency({ ...counted, OR: [{ categoryId }, { expenseOffsetCategoryId: categoryId }] }, currency)
  ]);
  const lines = [
    await line("expenses", fromRecords(expenses, 1, currency), own, limit),
    await line("refunds", fromRecords(refunds, -1, currency), own, limit)
  ];

  const key = `expense:${categoryId}`;
  const known = (totals.rowTotals.get(key) ?? zero).minus(totals.reimbursementsByCategoryId.get(categoryId) ?? zero);
  const partial = gaps.unconverted.has(key) || gaps.unconverted.has(categoryId);
  const total = partial && !totals.rowTotals.has(key) && !totals.reimbursementsByCategoryId.has(categoryId) ? null : known;
  const rest = total && lines.reduce((sum, { subtotal }) => sum.minus(subtotal ?? 0), total);
  const { pricesAsOf, disclosures } = everyone.notes();

  return {
    ...breakdown(categoryId, "group", currency, total, [
      ...lines,
      // Nothing known of the others while a rate is missing is unknown, not zero.
      { key: "otherMembers", subtotal: partial && rest?.isZero() ? null : rest, partial, rounding: zero, count: null, rows: [] }
    ]),
    partial,
    excluded: own.notes().excluded,
    disclosures: [
      ...(partial ? (["rates_missing"] as const) : []),
      ...disclosures.filter((disclosure) => disclosure === "stale_prices"),
      ...(lost ? (["deleted_account_currency_unknown"] as const) : [])
    ],
    ...(pricesAsOf ? { pricesAsOf } : {})
  };
}

/**
 * The records behind one category's figure in the category report and budgets. Net expense: own expenses, less refunds
 * and others' accepted shares, plus the user's accepted shares. Net income: own income, less the refunds in it and others'
 * accepted shares, plus the user's. `amountMode: "gross"` keeps the first line only. The signed subtotals add up to
 * `total` exactly. Without `categoryId` it explains Uncategorized. `limit` caps the rows of each line, never its subtotal
 * or `count`. For `scope: "group"` see {@link groupCategoryRecords}.
 */
export async function getCategoryRecords(userId: string, requested: CategoryRecordsQuery) {
  const { categoryId: requestedCategory, categoryIds: _ignored, limit = DEFAULT_LIMIT, recordType = "expense", scope, ...rest } = requested;
  const categoryId = requestedCategory ?? null;
  if (scope === "group") {
    if (!categoryId) throw notFound("Category");
    return groupCategoryRecords(userId, categoryId, limit);
  }
  const filters = await withEffectiveTimeZone(userId, rest);
  const converter = createDisplayConverter(await resolveReportCurrency(userId, filters));
  const { currency } = converter;
  const where = { ...baseReportWhere(userId, filters), categoryId };
  const net = filters.amountMode !== "gross";

  const [records, refunds, shares] = await Promise.all([
    prisma.transaction.findMany({
      where: { ...where, type: recordType, ...(recordType === "income" ? { AND: [nonCardIncomeWhere] } : {}) },
      select: { ...recordSelect, expenseOffsetCategoryId: true }
    }),
    recordType === "expense" && categoryId && net
      ? prisma.transaction.findMany({
          where: { ...offsetReportWhere(userId, filters), expenseOffsetCategoryId: categoryId },
          select: recordSelect
        })
      : [],
    net ? getShareEntries(where, converter) : []
  ]);

  const fromShares = (own: boolean): Entry[] =>
    shares
      .filter((share) => share.own === own && share.type === recordType)
      .map((share) => ({ ...share.record, counted: own ? share.shareAmount : share.shareAmount.negated(), from: share.currency }));

  const lines: Line[] = [await line(recordType === "expense" ? "expenses" : "income", fromRecords(records, 1, currency), converter, limit)];
  if (net) {
    lines.push(
      recordType === "expense"
        ? await line("refunds", fromRecords(refunds, -1, currency), converter, limit)
        : await line("incomeRefunds", fromRecords(records.filter((record) => record.expenseOffsetCategoryId), -1, currency), converter, limit),
      await line("othersShares", fromShares(false), converter, limit),
      await line("ownShares", fromShares(true), converter, limit)
    );
  }
  const sum = lines.reduce((total, { subtotal }) => total.plus(subtotal ?? 0), zero);
  // With nothing converted at all there is no known part to show.
  const unknown = lines.some((item) => item.partial) && lines.every((item) => item.subtotal === null || item.count === 0);

  return {
    ...breakdown(categoryId, "you", currency, unknown ? null : sum, lines),
    // The same caveat as the report and the budget it explains, for this category's own records and refunds.
    ...(await reportNotes(converter, {
      AND: [baseReportWhere(userId, filters), categoryId ? { OR: [{ categoryId }, { expenseOffsetCategoryId: categoryId }] } : { categoryId }]
    }))
  };
}
