import { localDateOf } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";
import { createDisplayConverter } from "../../currencies/utils/displayConverter.js";
import { hasUnknownAccountCurrency } from "../../reports/services/chargedAmount.service.js";
import { getCategoryTotals } from "../../reports/services/read.service.js";
import { baseReportWhere } from "../../reports/utils/reportFilters.js";

const PARTIAL_NOTE = "Partial figure: amounts without an exchange rate are not included.";
const OUTDATED_NOTE = "Includes amounts converted with an outdated price.";

// Amounts leave as exact decimal strings; a partial or outdated figure also says so in words.
function figures(limit: Prisma.Decimal, spent: Prisma.Decimal, partial: boolean, outdated: boolean) {
  const note = [partial && PARTIAL_NOTE, outdated && OUTDATED_NOTE].filter(Boolean).join(" ");
  return {
    limit: limit.toFixed(),
    spent: spent.toFixed(),
    remaining: limit.minus(spent).toFixed(),
    partial,
    ...(note ? { note } : {})
  };
}

/**
 * The caller's category budgets with the current local month's progress. `spent` comes from the category report's own
 * calculation, so the two cannot differ. Archived, group and non-expense categories are left out. `partial` marks a
 * figure that omits an amount with no exchange rate, `note` also says when an outdated price was used; `total` is null unless every budget shares one currency.
 * `currency` is the one a newly entered limit would be stored in.
 */
export async function listCategoryBudgets(userId: string, requestedTimeZone?: string) {
  const timeZone = await resolveEffectiveTimeZone(userId, requestedTimeZone);
  const today = localDateOf(new Date(), timeZone);
  const month = `${today.y}-${String(today.m).padStart(2, "0")}`;
  const lastDay = new Date(Date.UTC(today.y, today.m, 0)).getUTCDate();
  const filters = { timeZone, dateFrom: `${month}-01`, dateTo: `${month}-${lastDay}` };

  const rows = await prisma.categoryUser.findMany({
    where: {
      userId,
      monthlyBudget: { not: null },
      category: { groupId: null, type: "expense", isArchived: false }
    },
    select: {
      categoryId: true,
      monthlyBudget: true,
      monthlyBudgetCurrency: true,
      category: { select: { name: true, color: true } }
    },
    orderBy: { category: { name: "asc" } }
  });

  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { preferredCurrency: true } });
  const currencies = [...new Set(rows.map((row) => row.monthlyBudgetCurrency!))];
  const totalsByCurrency = new Map(
    await Promise.all(
      currencies.map(async (currency) => {
        const gaps = { unconverted: new Set<string | null>(), outdated: new Set<string | null>() };
        const totals = await getCategoryTotals(userId, filters, createDisplayConverter(currency), gaps);
        return [currency, { ...totals, ...gaps }] as const;
      })
    )
  );

  const zero = new Prisma.Decimal(0);
  const valued = rows.map((row) => {
    const currency = row.monthlyBudgetCurrency!;
    const totals = totalsByCurrency.get(currency)!;
    const key = `expense:${row.categoryId}`;
    const limit = row.monthlyBudget!;
    const spent = (totals.rowTotals.get(key) ?? zero).minus(totals.reimbursementsByCategoryId.get(row.categoryId) ?? zero);
    return {
      categoryId: row.categoryId,
      name: row.category.name,
      color: row.category.color,
      currency,
      ...figures(
        limit,
        spent,
        totals.unconverted.has(key) || totals.unconverted.has(row.categoryId),
        totals.outdated.has(key) || totals.outdated.has(row.categoryId)
      ),
      outdated: totals.outdated.has(key) || totals.outdated.has(row.categoryId),
      // Rounded down so the figure never reads 100 before the limit is reached.
      percent: spent.div(limit).times(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN)
    };
  });

  const budgets = valued.map(({ outdated: _outdated, ...budget }) => budget);
  const sum = (pick: (budget: (typeof budgets)[number]) => string) =>
    budgets.reduce((acc, budget) => acc.plus(pick(budget)), zero);
  const total =
    currencies.length === 1
      ? {
          currency: currencies[0]!,
          ...figures(sum((b) => b.limit), sum((b) => b.spent), budgets.some((b) => b.partial), valued.some((b) => b.outdated))
        }
      : null;

  // The same disclosure as the reports, for the records each budget's currency converts.
  const lost = await Promise.all(
    currencies.map((currency) => {
      const ids = rows.filter((row) => row.monthlyBudgetCurrency === currency).map((row) => row.categoryId);
      return hasUnknownAccountCurrency(
        { AND: [baseReportWhere(userId, filters), { OR: [{ categoryId: { in: ids } }, { expenseOffsetCategoryId: { in: ids } }] }] },
        currency
      );
    })
  );
  const disclosures = lost.some(Boolean) ? (["deleted_account_currency_unknown"] as const) : [];

  return { month, currency: (user.preferredCurrency || "USD").toUpperCase(), budgets, total, disclosures };
}
