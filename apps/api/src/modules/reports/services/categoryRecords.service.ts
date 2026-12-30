import { currencyFractionDigits, type CategoryRecordsQuery } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { createDisplayConverter, type DisplayConverter } from "../../currencies/utils/displayConverter.js";
import { baseReportWhere, dateRangeWhere, nonCardIncomeWhere, offsetReportWhere } from "../utils/reportFilters.js";
import { currentMonth, groupBudgetRows, groupTimeZone, spendingOutside } from "../../categories/services/budget.read.service.js";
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

/**
 * What the shown `parts` lack to add up to the shown `total`, halves rounded away from zero as the web formats them.
 * Rounding each of n parts can leave at most n half minor units: anything larger is a defect, never called rounding.
 */
export function roundingOf(total: Prisma.Decimal, parts: Prisma.Decimal[], currency: string, figure: string) {
  const digits = currencyFractionDigits(currency);
  const rest = parts.reduce((left, part) => left.minus(part.toDecimalPlaces(digits)), total.toDecimalPlaces(digits));
  const reconciled = rest.abs().lte(new Prisma.Decimal(10).pow(-digits).times(parts.length).div(2));
  if (!reconciled) console.warn("Category breakdown does not reconcile", { figure, currency });
  return { rounding: reconciled ? rest : zero, reconciled };
}

/**
 * One line of the breakdown. Its records are summed exactly per currency and each sum is converted once, as the report
 * does; `subtotal` adds those `currencies`. A row's `counted` is only its own approximate conversion. A sum with no rate is
 * never counted as zero: the line is `partial`, and its `subtotal` is `null` when nothing in it could be converted.
 */
async function line(key: LineKey, entries: Entry[], converter: DisplayConverter, limit: number) {
  const sums = new Map<string, Prisma.Decimal>();
  for (const { from, counted } of entries) sums.set(from, (sums.get(from) ?? zero).plus(counted));
  const converted = await Promise.all(
    [...sums].sort(([a], [b]) => a.localeCompare(b)).map(async ([from, amount]) => ({ from, amount, ...(await converter.convert(amount, from)) }))
  );
  const known = converted.flatMap(({ value }) => (value ? [value] : []));
  const partial = known.length < converted.length;
  const subtotal = partial && !known.length ? null : known.reduce((sum, value) => sum.plus(value), zero);
  const rateOf = (rate: Prisma.Decimal.Value | undefined) => (rate === undefined ? null : new Prisma.Decimal(rate).toFixed());

  const rows = await Promise.all(
    [...entries]
      .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0) || a.id.localeCompare(b.id))
      .slice(0, limit)
      .map(async ({ counted, from, amount, ...entry }) => {
        const approximate = await converter.convert(counted, from);
        return {
          ...entry,
          amount: amount.toFixed(),
          from,
          summed: counted.toFixed(),
          counted: approximate.value?.toFixed() ?? null,
          // The exact amount the account was charged replaces a market rate.
          applied: from !== entry.currency && from === converter.currency,
          rate: rateOf(approximate.rate),
          rateAsOf: approximate.asOf ?? null,
          outdated: approximate.status === "outdated"
        };
      })
  );
  const { rounding, reconciled } = subtotal ? roundingOf(subtotal, known, converter.currency, key) : { rounding: zero, reconciled: true };
  return {
    key,
    subtotal,
    partial,
    rounding,
    reconciled,
    count: entries.length,
    currencies: converted.map(({ from, amount, value, rate, asOf, status }) => ({
      currency: from,
      amount: amount.toFixed(),
      converted: value?.toFixed() ?? null,
      rate: rateOf(rate),
      rateAsOf: asOf ?? null,
      outdated: status === "outdated"
    })),
    rows
  };
}

/** A line before serialization; `count` is `null` for one whose records are not listed. */
type Line = Omit<Awaited<ReturnType<typeof line>>, "key" | "count"> & { key: LineKey | "otherMembers"; count: number | null };

/**
 * The viewer's settlement records that match the figure's filters, which it leaves out: listed so they can be seen.
 */
async function settlementRecords(where: Prisma.TransactionWhereInput, limit: number) {
  const [count, records] = await Promise.all([
    prisma.transaction.count({ where }),
    prisma.transaction.findMany({ where, select: recordSelect, orderBy: [{ date: "desc" }, { id: "asc" }], take: limit })
  ]);
  return {
    count,
    rows: records.map((record) => ({
      transactionId: record.id,
      name: record.name,
      date: record.date,
      amount: record.amount.toFixed(),
      currency: record.executionCurrency
    }))
  };
}

/** The response: exact decimal strings, and what the shown subtotals lack to add up to the shown total. */
function breakdown(categoryId: string | null, scope: "you" | "group", currency: string, total: Prisma.Decimal | null, lines: Line[]) {
  const parts = lines.flatMap(({ subtotal }) => (subtotal ? [subtotal] : []));
  const whole = total ? roundingOf(total, parts, currency, "total") : { rounding: zero, reconciled: true };
  return {
    categoryId,
    scope,
    currency,
    total: total?.toFixed() ?? null,
    rounding: whole.rounding.toFixed(),
    reconciled: whole.reconciled && lines.every((item) => item.reconciled),
    lines: lines.map(({ reconciled: _reconciled, ...item }) => ({ ...item, subtotal: item.subtotal?.toFixed() ?? null, rounding: item.rounding.toFixed() }))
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

/** Which of a group's budget figures: one category's, all its spending, or what no counted limit covers. */
type GroupFigure = { categoryId: string } | { groupId: string; outsideBudgets: boolean };

/**
 * A group budget figure for a member: the viewer's own expenses and refunds, and everything else as one amount with
 * nothing that identifies a record, who made it or its currency. The total comes from the budget's own calculation
 * ({@link getGroupCategoryTotals}, {@link spendingOutside}); only the viewer's records date the prices.
 */
async function groupRecords(userId: string, figure: GroupFigure, limit: number) {
  const categoryId = "categoryId" in figure ? figure.categoryId : null;
  const member = { members: { some: { userId } } };
  const groupId =
    "groupId" in figure
      ? figure.groupId
      : (await prisma.category.findFirst({ where: { id: figure.categoryId, type: "expense", group: member }, select: { groupId: true } }))?.groupId;
  const group = groupId ? await prisma.group.findFirst({ where: { id: groupId, ...member }, select: { currency: true } }) : null;
  const currency = group?.currency;
  if (!groupId || !currency) throw notFound(categoryId ? "Category" : "Group");
  const { filters } = currentMonth(await groupTimeZone(groupId));
  const date = dateRangeWhere(filters);
  const period = { groupId, ...(date ? { date } : {}) };

  // Categories with a limit that counts are the ones "outside budget limits" leaves out.
  const limited = new Set(
    "outsideBudgets" in figure && figure.outsideBudgets
      ? (await groupBudgetRows(userId, groupId)).filter((row) => row.currency === currency).map((row) => row.categoryId)
      : []
  );
  const outside = { OR: [{ categoryId: null }, { categoryId: { notIn: [...limited] } }] };
  const expensesOf: Prisma.TransactionWhereInput = { type: "expense", ...(categoryId ? { categoryId } : outside) };
  const refundsOf: Prisma.TransactionWhereInput = {
    type: "income",
    expenseOffsetCategoryId: categoryId ?? { not: null, notIn: [...limited] }
  };

  // Two converters: the group's one has seen other members' currencies, so only the viewer's names or dates any.
  const own = createDisplayConverter(currency);
  const everyone = createDisplayConverter(currency);
  const gaps = { unconverted: new Set<string | null>(), outdated: new Set<string | null>() };
  const counted = { ...period, isSettlement: false };
  const [totals, expenses, refunds, settlements, lost] = await Promise.all([
    getGroupCategoryTotals(userId, groupId, filters, everyone, gaps),
    prisma.transaction.findMany({ where: { ...counted, userId, ...expensesOf }, select: recordSelect }),
    prisma.transaction.findMany({ where: { ...counted, userId, ...refundsOf }, select: recordSelect }),
    settlementRecords({ ...period, userId, isSettlement: true, AND: [{ OR: [expensesOf, refundsOf] }] }, limit),
    hasUnknownAccountCurrency(categoryId ? { ...counted, OR: [{ categoryId }, { expenseOffsetCategoryId: categoryId }] } : counted, currency)
  ]);
  const lines: Line[] = [
    await line("expenses", fromRecords(expenses, 1, currency), own, limit),
    await line("refunds", fromRecords(refunds, -1, currency), own, limit)
  ];

  let total: Prisma.Decimal | null;
  let partial: boolean;
  if (categoryId) {
    const key = `expense:${categoryId}`;
    partial = gaps.unconverted.has(key) || gaps.unconverted.has(categoryId);
    total =
      partial && !totals.rowTotals.has(key) && !totals.reimbursementsByCategoryId.has(categoryId)
        ? null
        : (totals.rowTotals.get(key) ?? zero).minus(totals.reimbursementsByCategoryId.get(categoryId) ?? zero);
  } else {
    const spending = spendingOutside(currency, limited, { ...totals, ...gaps });
    partial = spending.partial;
    total = spending.spent === null ? null : new Prisma.Decimal(spending.spent);
  }
  const rest = total && lines.reduce((sum, { subtotal }) => sum.minus(subtotal ?? 0), total);
  lines.push({
    key: "otherMembers",
    // Nothing known of the others while a rate is missing is unknown, not zero.
    subtotal: partial && rest?.isZero() ? null : rest,
    partial,
    rounding: zero,
    reconciled: true,
    count: null,
    currencies: [],
    rows: []
  });
  const { pricesAsOf, excluded, disclosures } = own.notes();

  return {
    ...breakdown(categoryId, "group", currency, total, lines),
    settlements,
    partial,
    excluded,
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
 * or `count`. `settlements` lists the matching records left out as settlements. For `scope: "group"` see {@link groupRecords}.
 */
export async function getCategoryRecords(userId: string, requested: CategoryRecordsQuery) {
  const { categoryId: requestedCategory, categoryIds: _ignored, limit = DEFAULT_LIMIT, recordType = "expense", scope, outsideBudgets, ...rest } = requested;
  const categoryId = requestedCategory ?? null;
  if (scope === "group") {
    if (!categoryId && !rest.groupId) throw notFound("Group");
    return groupRecords(userId, categoryId ? { categoryId } : { groupId: rest.groupId!, outsideBudgets: Boolean(outsideBudgets) }, limit);
  }
  const filters = await withEffectiveTimeZone(userId, rest);
  const converter = createDisplayConverter(await resolveReportCurrency(userId, filters));
  const { currency } = converter;
  const where = { ...baseReportWhere(userId, filters), categoryId };
  const net = filters.amountMode !== "gross";

  const { isSettlement: _excluded, categoryId: _category, ...period } = where;
  const ofFigure: Prisma.TransactionWhereInput[] = [
    { type: recordType, categoryId },
    ...(recordType === "expense" && categoryId && net ? [{ type: "income" as const, expenseOffsetCategoryId: categoryId }] : [])
  ];
  const [records, refunds, shares, settlements] = await Promise.all([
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
    net ? getShareEntries(where, converter) : [],
    settlementRecords({ ...period, isSettlement: true, AND: [{ OR: ofFigure }] }, limit)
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
    settlements,
    // The same caveat as the report and the budget it explains, for this category's own records and refunds.
    ...(await reportNotes(converter, {
      AND: [baseReportWhere(userId, filters), categoryId ? { OR: [{ categoryId }, { expenseOffsetCategoryId: categoryId }] } : { categoryId }]
    }))
  };
}
