import type { CreditCardCredits, ReportFilters } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";
import { calculateMonthlyCashflow } from "../../transactions/utils/transactionCalculations.js";
import { createDisplayConverter, type DisplayConverter } from "../../currencies/utils/displayConverter.js";
import type { CurrencyGroupedSum } from "../types/reports.types.js";
import {
  baseReportWhere,
  cashflowReportWhere,
  dateRangeWhere,
  nonCardIncomeWhere,
  offsetReportWhere,
  selectedCategoryIds,
  selectedGroupIds
} from "../utils/reportFilters.js";
import { getAcceptedShareRows, getShareCashflowRows } from "./shareOffsets.service.js";
import { prepareCategoryChartRows } from "../utils/categoryChartRows.js";
import { chargedAmount, chargedSums, hasUnknownAccountCurrency } from "./chargedAmount.service.js";

/** Fills `filters.timeZone` with the effective zone (request zone, else profile zone, else UTC) so bare date bounds and month buckets use one zone. */
export async function withEffectiveTimeZone(userId: string, filters: ReportFilters): Promise<ReportFilters> {
  return { ...filters, timeZone: await resolveEffectiveTimeZone(userId, filters.timeZone) };
}

/** Resolves the currency a report renders in: the explicit filter choice, else the currency of the one selected group the caller belongs to, else their preferred currency. */
export async function resolveReportCurrency(userId: string, filters: Pick<ReportFilters, "currency" | "groupId" | "groupIds">) {
  if (filters.currency) return filters.currency;

  const groupIds = selectedGroupIds(filters);
  if (groupIds.length === 1) {
    const group = await prisma.group.findFirst({
      where: { id: groupIds[0]!, members: { some: { userId } } },
      select: { currency: true }
    });
    if (group?.currency) return group.currency;
  }

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { preferredCurrency: true }
  });
  return (user.preferredCurrency || "USD").toUpperCase();
}

/**
 * Collapses per-currency buckets into one total per `keyOf`: each key's amounts are added per currency (and share line),
 * then converted and rounded half-up to the converter currency's minor units once, so every report of the same records
 * gets the same total. A sum with no rate is left out and recorded by the converter. `gaps` also receives the keys of
 * sums left out or valued with an outdated price.
 */
export async function collapseCurrencySums<TRow extends CurrencyGroupedSum, TKey>(
  rows: TRow[],
  keyOf: (row: TRow) => TKey,
  converter: DisplayConverter,
  gaps?: { unconverted: Set<TKey>; outdated: Set<TKey> }
): Promise<Map<TKey, Prisma.Decimal>> {
  const sums = new Map<string, { key: TKey; currency: string; amount: Prisma.Decimal }>();
  for (const row of rows) {
    const key = keyOf(row);
    const id = JSON.stringify([key, row.executionCurrency, row.line]);
    const amount = (sums.get(id)?.amount ?? new Prisma.Decimal(0)).plus(row._sum.amount ?? 0);
    sums.set(id, { key, currency: row.executionCurrency, amount });
  }

  const totals = new Map<TKey, Prisma.Decimal>();
  for (const { key, currency, amount } of sums.values()) {
    if (amount.isZero()) continue;

    const { value, status } = await converter.convert(amount, currency);
    if (status === "outdated") gaps?.outdated.add(key);
    if (!value) {
      gaps?.unconverted.add(key);
      continue;
    }
    totals.set(key, (totals.get(key) ?? new Prisma.Decimal(0)).plus(value));
  }

  return totals;
}

/** Sums a single currency-grouped bucket set into one exact converted total. */
async function sumCurrencyRows(
  rows: CurrencyGroupedSum[],
  converter: DisplayConverter
): Promise<Prisma.Decimal> {
  const totals = await collapseCurrencySums(rows, () => "total", converter);
  return totals.get("total") ?? new Prisma.Decimal(0);
}

/** Sums credits that reduced credit-card debt: transfers into a card plus all income booked on a card, split by `creditCardKind`. Independent of the amount mode. */
async function getCreditCardCredits(
  userId: string,
  baseWhere: Prisma.TransactionWhereInput,
  converter: DisplayConverter
): Promise<CreditCardCredits> {
  const [transferRows, incomeRows] = await Promise.all([
    chargedSums(
      userId,
      [],
      {
        ...baseWhere,
        type: "transfer",
        OR: [{ transferToAccount: { type: "credit_card" } }, { transferToAccountId: null, fromDeletedCard: true }]
      },
      converter.currency,
      "destination"
    ),
    chargedSums(
      userId,
      ["creditCardKind"],
      {
        ...baseWhere,
        type: "income",
        OR: [{ account: { type: "credit_card" } }, { accountId: null, OR: [{ fromDeletedCard: true }, { creditCardKind: { not: null } }] }]
      },
      converter.currency
    )
  ]);
  const transfers = await sumCurrencyRows(transferRows, converter);
  const byKind = await collapseCurrencySums(
    incomeRows,
    (row) =>
      row.creditCardKind === "payment" ||
      row.creditCardKind === "refund" ||
      row.creditCardKind === "cashback"
        ? row.creditCardKind
        : "other",
    converter
  );
  const zero = new Prisma.Decimal(0);
  const payments = byKind.get("payment") ?? zero;
  const refunds = byKind.get("refund") ?? zero;
  const cashback = byKind.get("cashback") ?? zero;
  const other = byKind.get("other") ?? zero;

  return {
    total: transfers.plus(payments).plus(refunds).plus(cashback).plus(other).toString(),
    transfers: transfers.toString(),
    payments: payments.toString(),
    refunds: refunds.toString(),
    cashback: cashback.toString(),
    other: other.toString()
  };
}

/** The converter's notes, plus the caveat for rows under `where` whose deleted account's currency is unknown. */
export async function reportNotes(converter: DisplayConverter, where: Prisma.TransactionWhereInput) {
  const notes = converter.notes();
  return (await hasUnknownAccountCurrency(where, converter.currency))
    ? { ...notes, disclosures: [...notes.disclosures, "deleted_account_currency_unknown" as const] }
    : notes;
}

/** Computes the top-of-page income/expense/balance summary for the reports dashboard. Bare date bounds are local days in the effective time zone. */
export async function getSummaryReport(userId: string, requested: ReportFilters) {
  const filters = await withEffectiveTimeZone(userId, requested);
  const targetCurrency = await resolveReportCurrency(userId, filters);
  const baseWhere = baseReportWhere(userId, filters);
  const offsetWhere = offsetReportWhere(userId, filters);
  const converter = createDisplayConverter(targetCurrency);
  const [incomeRows, incomeOffsetRows, expenseRows, offsetRows, shareRows] =
    await Promise.all([
      chargedSums(userId, [], { ...baseWhere, type: "income", AND: [nonCardIncomeWhere] }, targetCurrency),
      chargedSums(
        userId,
        [],
        { ...baseWhere, type: "income", expenseOffsetCategoryId: { not: null }, AND: [nonCardIncomeWhere] },
        targetCurrency
      ),
      chargedSums(userId, [], { ...baseWhere, type: "expense" }, targetCurrency),
      chargedSums(userId, [], offsetWhere, targetCurrency),
      getAcceptedShareRows(baseWhere, converter)
    ]);
  const expenseReimbursementRows = [...offsetRows, ...shareRows.expense];

  const [
    totalGrossIncome,
    incomeOffsets,
    totalGrossExpenses,
    totalExpenseReimbursements,
    incomeShares
  ] = await Promise.all([
    sumCurrencyRows(incomeRows, converter),
    sumCurrencyRows(incomeOffsetRows, converter),
    sumCurrencyRows(expenseRows, converter),
    sumCurrencyRows(expenseReimbursementRows, converter),
    sumCurrencyRows(shareRows.income, converter)
  ]);
  const totalNetIncome = totalGrossIncome.minus(incomeOffsets).minus(incomeShares);
  const totalNetExpenses = totalGrossExpenses.minus(totalExpenseReimbursements);
  // Card credits describe what reduced the card's debt, settlement money included.
  const { isSettlement: _marked, ...cardWhere } = baseWhere;
  const creditCardCredits = await getCreditCardCredits(userId, cardWhere, converter);
  const amountMode = filters.amountMode ?? "net";
  const reportIncome = amountMode === "gross" ? totalGrossIncome : totalNetIncome;
  const reportExpenses =
    amountMode === "gross" ? totalGrossExpenses : totalNetExpenses;

  return {
    summary: {
      totalIncome: totalNetIncome.toNumber(),
      totalGrossIncome: totalGrossIncome.toNumber(),
      totalNetIncome: totalNetIncome.toNumber(),
      totalIncomeOffsets: totalGrossIncome.minus(totalNetIncome).toNumber(),
      totalExpenses: totalNetExpenses.toNumber(),
      totalGrossExpenses: totalGrossExpenses.toNumber(),
      totalExpenseReimbursements: totalExpenseReimbursements.toNumber(),
      totalNetExpenses: totalNetExpenses.toNumber(),
      currentBalance: totalGrossIncome.minus(totalGrossExpenses).toNumber(),
      reportIncome: reportIncome.toNumber(),
      reportExpenses: reportExpenses.toNumber(),
      reportBalance: reportIncome.minus(reportExpenses).toNumber(),
      creditCardCredits
    },
    currency: targetCurrency,
    ...(await reportNotes(converter, baseWhere))
  };
}

/**
 * The per-category totals behind the category report, exact and in the converter's currency. `filters.timeZone` must
 * already be the effective zone. Amounts lacking a rate are left out; `gaps` receives the keys (`type:categoryId` for
 * rows, the category id for reimbursements) that are missing an amount or include an outdated price.
 */
export async function getCategoryTotals(
  userId: string,
  filters: ReportFilters,
  converter: DisplayConverter,
  gaps?: { unconverted: Set<string | null>; outdated: Set<string | null> }
) {
  const baseWhere = baseReportWhere(userId, filters);
  const offsetWhere = offsetReportWhere(userId, filters);
  const [rows, offsetRows, shareRows, incomeOffsetRows] = await Promise.all([
    chargedSums(
      userId,
      ["categoryId", "type"],
      { ...baseWhere, OR: [{ type: "expense" }, { type: "income", AND: [nonCardIncomeWhere] }] },
      converter.currency
    ),
    chargedSums(userId, ["expenseOffsetCategoryId"], offsetWhere, converter.currency),
    getAcceptedShareRows(baseWhere, converter),
    chargedSums(
      userId,
      ["categoryId"],
      { ...baseWhere, type: "income", expenseOffsetCategoryId: { not: null }, AND: [nonCardIncomeWhere] },
      converter.currency
    )
  ]);

  const expenseReimbursementRows = [...offsetRows, ...shareRows.expense];
  const incomeShareRows = shareRows.income;

  const rowTotals = await collapseCurrencySums(
    rows,
    (row) => `${row.type}:${row.categoryId ?? "uncategorized"}`,
    converter,
    gaps
  );
  const reimbursementsByCategoryId = await collapseCurrencySums(
    expenseReimbursementRows,
    (row) => row.expenseOffsetCategoryId,
    converter,
    gaps
  );
  const incomeOffsetsByCategoryId = await collapseCurrencySums(
    [...incomeOffsetRows, ...incomeShareRows],
    (row) => row.categoryId,
    converter,
    gaps
  );

  return { rows, expenseReimbursementRows, incomeShareRows, rowTotals, reimbursementsByCategoryId, incomeOffsetsByCategoryId };
}

/**
 * Every member's spending in a group, per expense category, for the group budget. Unlike {@link getCategoryTotals} it is
 * not one person's responsibility: each expense filed in the group counts once in full, minus expense offsets; accepted
 * shares add nothing and settlement-marked records are left out. A foreign purchase counts its member's charged amount
 * (see {@link chargedSums}). `gaps` as in {@link getCategoryTotals}.
 */
export async function getGroupCategoryTotals(
  userId: string,
  groupId: string,
  filters: ReportFilters,
  converter: DisplayConverter,
  gaps?: { unconverted: Set<string | null>; outdated: Set<string | null> }
) {
  const date = dateRangeWhere(filters);
  const where = {
    groupId,
    group: { members: { some: { userId } } },
    isSettlement: false,
    ...(date ? { date } : {})
  };
  const [rows, offsetRows] = await Promise.all([
    chargedSums(null, ["categoryId"], { ...where, type: "expense" }, converter.currency),
    chargedSums(null, ["expenseOffsetCategoryId"], { ...where, type: "income", expenseOffsetCategoryId: { not: null } }, converter.currency)
  ]);

  const rowTotals = await collapseCurrencySums(rows, (row) => `expense:${row.categoryId ?? "uncategorized"}`, converter, gaps);
  const reimbursementsByCategoryId = await collapseCurrencySums(offsetRows, (row) => row.expenseOffsetCategoryId, converter, gaps);

  return { rowTotals, reimbursementsByCategoryId };
}

/** Computes per-category income/expense breakdown rows (chart-ready) for the reports dashboard. */
export async function getByCategoryReport(
  userId: string,
  requested: ReportFilters
) {
  const filters = await withEffectiveTimeZone(userId, requested);
  const targetCurrency = await resolveReportCurrency(userId, filters);
  const groupIds = selectedGroupIds(filters);
  const categoryIds = selectedCategoryIds(filters);
  const converter = createDisplayConverter(targetCurrency);
  const { rows, expenseReimbursementRows, incomeShareRows, rowTotals, reimbursementsByCategoryId, incomeOffsetsByCategoryId } =
    await getCategoryTotals(userId, filters, converter);

  const categories = await prisma.category.findMany({
    where: {
      users: { some: { userId } },
      ...(groupIds.length ? { groupId: { in: groupIds } } : {}),
      ...(categoryIds.length ? { id: { in: categoryIds } } : {})
    }
  });
  const categoryById = new Map(
    categories.map((category) => [category.id, category])
  );

  const rowCombos = new Map<
    string,
    { categoryId: string | null; type: "income" | "expense" }
  >();
  for (const row of rows) {
    const key = `${row.type}:${row.categoryId ?? "uncategorized"}`;
    if (!rowCombos.has(key)) {
      rowCombos.set(key, {
        categoryId: row.categoryId,
        type: row.type as "income" | "expense"
      });
    }
  }
  const rowKeys = new Set(rowCombos.keys());
  // Categories that only shares or reimbursements touch still get a row.
  const offsetOnly = [
    ...expenseReimbursementRows.map((row) => ({ categoryId: row.expenseOffsetCategoryId, type: "expense" as const })),
    ...incomeShareRows.map((row) => ({ categoryId: row.categoryId, type: "income" as const }))
  ];
  for (const { categoryId, type } of offsetOnly) {
    const key = `${type}:${categoryId ?? "uncategorized"}`;
    if (!rowKeys.has(key)) rowCombos.set(key, { categoryId, type });
  }

  const categoryRows = [...rowCombos.values()].map(
    ({ categoryId, type }) => {
      const category = categoryId ? categoryById.get(categoryId) : null;
      const key = `${type}:${categoryId ?? "uncategorized"}`;
      const zero = new Prisma.Decimal(0);
      const total = rowTotals.get(key) ?? zero;
      const reimbursementTotal =
        type === "expense"
          ? (reimbursementsByCategoryId.get(categoryId) ?? zero)
          : zero;
      const incomeOffsetTotal =
        type === "income" ? (incomeOffsetsByCategoryId.get(categoryId) ?? zero) : zero;
      const netIncomeTotal = type === "income" ? total.minus(incomeOffsetTotal) : zero;
      const netExpenseTotal = type === "expense" ? total.minus(reimbursementTotal) : zero;

      return {
        categoryId,
        categoryName: category?.name ?? "Uncategorized",
        categoryType: category?.type ?? null,
        categoryColor: category?.color ?? null,
        type,
        total: (type === "expense" ? netExpenseTotal : netIncomeTotal).toNumber(),
        grossIncomeTotal: (type === "income" ? total : zero).toNumber(),
        incomeOffsetTotal: incomeOffsetTotal.toNumber(),
        netIncomeTotal: netIncomeTotal.toNumber(),
        grossExpenseTotal: (type === "expense" ? total : zero).toNumber(),
        reimbursementTotal: reimbursementTotal.toNumber(),
        netExpenseTotal: netExpenseTotal.toNumber()
      };
    }
  );
  const amountMode = filters.amountMode ?? "net";

  return {
    expenseCategories: prepareCategoryChartRows(
      categoryRows,
      "expense",
      amountMode
    ),
    incomeCategories: prepareCategoryChartRows(
      categoryRows,
      "income",
      amountMode
    ),
    currency: targetCurrency,
    ...(await reportNotes(converter, baseReportWhere(userId, filters)))
  };
}

// ponytail: bounds memory for one report; past this many matching rows the report uses only the oldest and says `partial`; aggregate in SQL if it's ever reached.
export const MAX_CASHFLOW_TRANSACTIONS = 100_000;

/** Computes month-by-month income/expense/balance rows for the cashflow report; `partial` is true when more than `MAX_CASHFLOW_TRANSACTIONS` rows matched and only the oldest were used, or when rows with no rate are left out (their currencies are in `excluded`). */
export async function getMonthlyCashflowReport(
  userId: string,
  requested: ReportFilters,
  limit = MAX_CASHFLOW_TRANSACTIONS
) {
  const filters = await withEffectiveTimeZone(userId, requested);
  const targetCurrency = await resolveReportCurrency(userId, filters);
  const fetched = await prisma.transaction.findMany({
    where: cashflowReportWhere(userId, filters),
    select: {
      id: true,
      date: true,
      type: true,
      amount: true,
      accountAmount: true,
      executionCurrency: true,
      categoryId: true,
      expenseOffsetCategoryId: true,
      creditCardKind: true,
      fromDeletedCard: true,
      deletedAccountCurrency: true,
      account: { select: { type: true, currency: true } }
    },
    orderBy: { date: "asc" },
    take: limit + 1
  });
  const truncated = fetched.length > limit;
  const transactions = truncated ? fetched.slice(0, limit) : fetched;
  const converter = createDisplayConverter(targetCurrency);
  const rows = transactions.map(({ id: _id, account, accountAmount, ...transaction }) => {
    const charged = chargedAmount({ ...transaction, accountAmount, account }, targetCurrency);
    return { ...transaction, accountType: account?.type ?? null, amount: charged.amount, currency: charged.from };
  });
  let shareRows = await getShareCashflowRows(baseReportWhere(userId, filters), converter);
  if (truncated) {
    // A share whose record was cut off would net against nothing. The user's own shares have other people's records, so they stop at the last date read.
    const ids = new Set(transactions.map((transaction) => transaction.id));
    const until = transactions.at(-1)!.date;
    shareRows = shareRows.filter((row) => (row.own ? row.date <= until : ids.has(row.transactionId!)));
  }
  const amountMode = filters.amountMode ?? "net";
  const months = await calculateMonthlyCashflow(
    [...rows, ...shareRows].sort((a, b) => a.date.getTime() - b.date.getTime()),
    { categoryIds: selectedCategoryIds(filters) },
    filters.timeZone,
    converter
  );
  const cashflow = months.map((row) => ({
    ...row,
    reportIncome: amountMode === "gross" ? row.grossIncome : row.netIncome,
    reportExpenses: amountMode === "gross" ? row.grossExpenses : row.netExpenses
  }));

  return {
    cashflow,
    currency: targetCurrency,
    ...(await reportNotes(converter, cashflowReportWhere(userId, filters))),
    partial: truncated || converter.notes().partial
  };
}
