import type { CreditCardCredits, ReportFilters } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";
import { settlementTransactionWhere } from "../../transactions/services/transactionWhere.service.js";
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
import { getAcceptedShareRows, getRepayments, repaidShareWhere, shareAmounts, shareSelect } from "./shareOffsets.service.js";
import { prepareCategoryChartRows } from "../utils/categoryChartRows.js";

/** Fills `filters.timeZone` with the effective zone (request zone, else profile zone, else UTC) so bare date bounds and month buckets use one zone. */
async function withEffectiveTimeZone(userId: string, filters: ReportFilters): Promise<ReportFilters> {
  return { ...filters, timeZone: await resolveEffectiveTimeZone(userId, filters.timeZone) };
}

/** Resolves the currency a report renders in: the explicit filter choice, else the currency of the one selected group the caller belongs to, else their preferred currency. */
async function resolveReportCurrency(userId: string, filters: ReportFilters) {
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

/** Collapses per-currency `groupBy` buckets into a single map keyed by `keyOf`, valuing each bucket in the converter's currency (half-up to its minor units) before summing exactly; a bucket with no rate is left out and recorded by the converter. `gaps` also receives the keys of buckets left out or valued with an outdated price. */
async function collapseCurrencySums<TRow extends CurrencyGroupedSum, TKey>(
  rows: TRow[],
  keyOf: (row: TRow) => TKey,
  converter: DisplayConverter,
  gaps?: { unconverted: Set<TKey>; outdated: Set<TKey> }
): Promise<Map<TKey, Prisma.Decimal>> {
  const totals = new Map<TKey, Prisma.Decimal>();

  for (const row of rows) {
    const amount = row._sum.amount ?? new Prisma.Decimal(0);
    if (amount.isZero()) continue;

    const { value, status } = await converter.convert(amount, row.executionCurrency);
    const key = keyOf(row);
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
  baseWhere: Prisma.TransactionWhereInput,
  converter: DisplayConverter
): Promise<CreditCardCredits> {
  const [transferRows, incomeRows] = await Promise.all([
    prisma.transaction.groupBy({
      by: ["executionCurrency"],
      where: {
        ...baseWhere,
        type: "transfer",
        transferToAccount: { type: "credit_card" }
      },
      _sum: { amount: true }
    }),
    prisma.transaction.groupBy({
      by: ["creditCardKind", "executionCurrency"],
      where: { ...baseWhere, type: "income", account: { type: "credit_card" } },
      _sum: { amount: true }
    })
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

/** Computes the top-of-page income/expense/balance summary for the reports dashboard. Bare date bounds are local days in the effective time zone. */
export async function getSummaryReport(userId: string, requested: ReportFilters) {
  const filters = await withEffectiveTimeZone(userId, requested);
  const targetCurrency = await resolveReportCurrency(userId, filters);
  const baseWhere = baseReportWhere(userId, filters);
  const offsetWhere = offsetReportWhere(userId, filters);
  const [incomeRows, netIncomeRows, expenseRows, offsetRows, shareRows] =
    await Promise.all([
      prisma.transaction.groupBy({
        by: ["executionCurrency"],
        where: {
          ...baseWhere,
          type: "income",
          AND: [nonCardIncomeWhere]
        },
        _sum: { amount: true }
      }),
      prisma.transaction.groupBy({
        by: ["executionCurrency"],
        where: {
          ...baseWhere,
          type: "income",
          expenseOffsetCategoryId: null,
          creditorSettlementRequest: { isNot: repaidShareWhere },
          AND: [nonCardIncomeWhere]
        },
        _sum: { amount: true }
      }),
      prisma.transaction.groupBy({
        by: ["executionCurrency"],
        where: { ...baseWhere, type: "expense" },
        _sum: { amount: true }
      }),
      prisma.transaction.groupBy({
        by: ["executionCurrency"],
        where: { ...offsetWhere, creditorSettlementRequest: { isNot: repaidShareWhere } },
        _sum: { amount: true }
      }),
      getAcceptedShareRows(baseWhere)
    ]);
  const expenseReimbursementRows = [...offsetRows, ...shareRows];

  const converter = createDisplayConverter(targetCurrency);
  const repayments = await getRepayments(baseWhere, converter);
  const [
    totalGrossIncome,
    ordinaryNetIncome,
    totalGrossExpenses,
    totalExpenseReimbursements
  ] = await Promise.all([
    sumCurrencyRows(incomeRows, converter),
    sumCurrencyRows(netIncomeRows, converter),
    sumCurrencyRows(expenseRows, converter),
    sumCurrencyRows(expenseReimbursementRows, converter)
  ]);
  const totalNetIncome = repayments.reduce((total, { excess }) => total.plus(excess), ordinaryNetIncome);
  const totalNetExpenses = totalGrossExpenses.minus(totalExpenseReimbursements);
  const creditCardCredits = await getCreditCardCredits(baseWhere, converter);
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
    ...converter.notes()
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
    prisma.transaction.groupBy({
      by: ["categoryId", "type", "executionCurrency"],
      where: {
        ...baseWhere,
        OR: [
          { type: "expense" },
          { type: "income", AND: [nonCardIncomeWhere] }
        ]
      },
      _sum: { amount: true }
    }),
    prisma.transaction.groupBy({
      by: ["expenseOffsetCategoryId", "executionCurrency"],
      where: { ...offsetWhere, creditorSettlementRequest: { isNot: repaidShareWhere } },
      _sum: { amount: true }
    }),
    getAcceptedShareRows(baseWhere),
    prisma.transaction.groupBy({
      by: ["categoryId", "executionCurrency"],
      where: {
        ...baseWhere,
        type: "income",
        expenseOffsetCategoryId: { not: null },
        creditorSettlementRequest: { isNot: repaidShareWhere },
        AND: [nonCardIncomeWhere]
      },
      _sum: { amount: true }
    })
  ]);

  const expenseReimbursementRows = [...offsetRows, ...shareRows];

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
    incomeOffsetRows,
    (row) => row.categoryId,
    converter,
    gaps
  );
  for (const { categoryId, excluded } of await getRepayments(baseWhere, converter)) {
    incomeOffsetsByCategoryId.set(categoryId, excluded.plus(incomeOffsetsByCategoryId.get(categoryId) ?? 0));
  }

  return { rows, expenseReimbursementRows, rowTotals, reimbursementsByCategoryId, incomeOffsetsByCategoryId };
}

/**
 * Every member's spending in a group, per expense category, for the group budget. Unlike {@link getCategoryTotals} it is
 * not one person's responsibility: each expense filed in the group counts once in full, minus expense offsets, and both
 * transactions created by approving a settlement are left out. `gaps` as in {@link getCategoryTotals}.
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
    NOT: settlementTransactionWhere,
    ...(date ? { date } : {})
  };
  const [rows, offsetRows] = await Promise.all([
    prisma.transaction.groupBy({
      by: ["categoryId", "executionCurrency"],
      where: { ...where, type: "expense" },
      _sum: { amount: true }
    }),
    prisma.transaction.groupBy({
      by: ["expenseOffsetCategoryId", "executionCurrency"],
      where: { ...where, type: "income", expenseOffsetCategoryId: { not: null } },
      _sum: { amount: true }
    })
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
  const { rows, expenseReimbursementRows, rowTotals, reimbursementsByCategoryId, incomeOffsetsByCategoryId } =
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
  const seenReimbursementCategoryIds = new Set<string>();
  const reimbursementOnlyCombos: {
    categoryId: string;
    type: "expense";
  }[] = [];
  for (const row of expenseReimbursementRows) {
    const categoryId = row.expenseOffsetCategoryId;
    if (
      categoryId &&
      !rowKeys.has(`expense:${categoryId}`) &&
      !seenReimbursementCategoryIds.has(categoryId)
    ) {
      seenReimbursementCategoryIds.add(categoryId);
      reimbursementOnlyCombos.push({ categoryId, type: "expense" });
    }
  }

  const categoryRows = [...rowCombos.values(), ...reimbursementOnlyCombos].map(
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
    ...converter.notes()
  };
}

// ponytail: bounds memory for one report; past this many matching rows the report uses only the oldest and says `partial`; aggregate in SQL if it's ever reached.
export const MAX_CASHFLOW_TRANSACTIONS = 100_000;

/** Computes month-by-month income/expense/balance rows for the cashflow report; `partial` is true when more than `MAX_CASHFLOW_TRANSACTIONS` rows matched and only the oldest were used, or when rows with no rate are left out (their currencies are in `excluded`). */
export async function getMonthlyCashflowReport(
  userId: string,
  requested: ReportFilters
) {
  const filters = await withEffectiveTimeZone(userId, requested);
  const targetCurrency = await resolveReportCurrency(userId, filters);
  const fetched = await prisma.transaction.findMany({
    where: cashflowReportWhere(userId, filters),
    select: {
      date: true,
      type: true,
      amount: true,
      executionCurrency: true,
      categoryId: true,
      expenseOffsetCategoryId: true,
      account: { select: { type: true } },
      ...shareSelect
    },
    orderBy: { date: "asc" },
    take: MAX_CASHFLOW_TRANSACTIONS + 1
  });
  const truncated = fetched.length > MAX_CASHFLOW_TRANSACTIONS;
  const transactions = truncated ? fetched.slice(0, MAX_CASHFLOW_TRANSACTIONS) : fetched;
  const converter = createDisplayConverter(targetCurrency);
  const convertedTransactions = (
    await Promise.all(
      transactions.map(async ({ account, sharedExpense, creditorSettlementRequest, ...transaction }) => {
        const { value } = await converter.convert(transaction.amount, transaction.executionCurrency);
        if (!value) return [];
        const shares = await shareAmounts(transaction.type, { sharedExpense, creditorSettlementRequest }, value, converter);
        return [{ ...transaction, accountType: account?.type ?? null, amount: value, ...shares }];
      })
    )
  ).flat();

  const amountMode = filters.amountMode ?? "net";
  const cashflow = calculateMonthlyCashflow(
    convertedTransactions,
    { categoryIds: selectedCategoryIds(filters) },
    filters.timeZone
  ).map((row) => ({
    ...row,
    reportIncome: amountMode === "gross" ? row.grossIncome : row.netIncome,
    reportExpenses: amountMode === "gross" ? row.grossExpenses : row.netExpenses
  }));

  return {
    cashflow,
    currency: targetCurrency,
    ...converter.notes(),
    partial: truncated || converter.notes().partial
  };
}
