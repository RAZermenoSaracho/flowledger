import { localDateOf } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";
import { createDisplayConverter } from "../../currencies/utils/displayConverter.js";
import { getCategoryTotals } from "../../reports/services/read.service.js";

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

type MonthTotals = Awaited<ReturnType<typeof getCategoryTotals>> & { unconverted: Set<string | null>; outdated: Set<string | null> };

/**
 * One net-expense line per Group category the month's totals touch, unrated amounts included. A Group the user left
 * keeps its amounts but none of its current names.
 */
async function groupSpending(userId: string, currency: string, totals: MonthTotals) {
  // Row keys are `expense:<id>`, reimbursement keys the bare id; a category with no rate appears only in `unconverted`.
  const ids = [...totals.rowTotals.keys(), ...totals.reimbursementsByCategoryId.keys(), ...totals.unconverted]
    .filter((key): key is string => Boolean(key) && !key!.startsWith("income:"))
    .map((key) => key.replace("expense:", ""));
  const categories = await prisma.category.findMany({
    where: { id: { in: [...new Set(ids)] }, type: "expense", groupId: { not: null } },
    select: {
      id: true,
      name: true,
      color: true,
      group: { select: { id: true, name: true, members: { where: { userId }, select: { id: true } } } }
    },
    orderBy: [{ group: { name: "asc" } }, { name: "asc" }]
  });
  return categories.map((category) => {
    const key = `expense:${category.id}`;
    const partial = totals.unconverted.has(key) || totals.unconverted.has(category.id);
    const note = [partial && PARTIAL_NOTE, (totals.outdated.has(key) || totals.outdated.has(category.id)) && OUTDATED_NOTE]
      .filter(Boolean)
      .join(" ");
    return {
      categoryId: category.id,
      ...(category.group!.members.length
        ? { name: category.name, color: category.color, groupId: category.group!.id, groupName: category.group!.name }
        : { name: "Former group", color: null, groupId: null, groupName: "" }),
      currency,
      spent: (totals.rowTotals.get(key) ?? new Prisma.Decimal(0)).minus(totals.reimbursementsByCategoryId.get(category.id) ?? 0).toFixed(),
      partial,
      ...(note ? { note } : {})
    };
  });
}

/**
 * The caller's category budgets with the current local month's progress. `spent` comes from the category report's own
 * calculation, so the two cannot differ. Archived, group and non-expense categories are left out. `partial` marks a
 * figure that omits an amount with no exchange rate, `note` also says when an outdated price was used; `total` is null unless every budget shares one currency.
 * `currency` is the one a newly entered limit would be stored in. `groupSpending` lists, without limits, the user's
 * own net expense of the month in Group categories (their expenses and accepted shares), in that currency.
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
  const preferred = (user.preferredCurrency || "USD").toUpperCase();
  const currencies = [...new Set([...rows.map((row) => row.monthlyBudgetCurrency!), preferred])];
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
  const limitCurrencies = [...new Set(budgets.map((budget) => budget.currency))];
  const total =
    limitCurrencies.length === 1
      ? {
          currency: limitCurrencies[0]!,
          ...figures(sum((b) => b.limit), sum((b) => b.spent), budgets.some((b) => b.partial), valued.some((b) => b.outdated))
        }
      : null;

  return { month, currency: preferred, budgets, total, groupSpending: await groupSpending(userId, preferred, totalsByCurrency.get(preferred)!) };
}
