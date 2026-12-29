import { localDateOf } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";
import { createDisplayConverter } from "../../currencies/utils/displayConverter.js";
import { notFound } from "../../../utils/httpError.js";
import { getCategoryTotals, getGroupCategoryTotals } from "../../reports/services/read.service.js";
import type { ReportFilters } from "@flowledger/shared";

const PARTIAL_NOTE = "Partial figure: amounts without an exchange rate are not included.";
const OUTDATED_NOTE = "Includes amounts converted with an outdated price.";
const PENDING_NOTE = "Incomplete: limits in another currency are not counted until they are set again.";
const zero = new Prisma.Decimal(0);

const joinNotes = (...notes: (string | false)[]) => {
  const note = notes.filter(Boolean).join(" ");
  return note ? { note } : {};
};

// Amounts leave as exact decimal strings; a partial or outdated figure also says so in words.
function figures(limit: Prisma.Decimal, spent: Prisma.Decimal, partial: boolean, outdated: boolean) {
  return {
    limit: limit.toFixed(),
    spent: spent.toFixed(),
    remaining: limit.minus(spent).toFixed(),
    // Rounded down so the figure never reads 100 before the limit is reached.
    percent: spent.div(limit).times(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN),
    partial,
    ...joinNotes(partial && PARTIAL_NOTE, outdated && OUTDATED_NOTE)
  };
}

type Totals = Pick<Awaited<ReturnType<typeof getCategoryTotals>>, "rowTotals" | "reimbursementsByCategoryId"> & {
  unconverted: Set<string | null>;
  outdated: Set<string | null>;
};

/** One category's figures from the per-category totals. */
function categoryFigures(categoryId: string, limit: Prisma.Decimal, totals: Totals) {
  const key = `expense:${categoryId}`;
  const spent = (totals.rowTotals.get(key) ?? zero).minus(totals.reimbursementsByCategoryId.get(categoryId) ?? zero);
  const outdated = totals.outdated.has(key) || totals.outdated.has(categoryId);
  const partial = totals.unconverted.has(key) || totals.unconverted.has(categoryId);
  return { ...figures(limit, spent, partial, outdated), outdated };
}

/** The sum of the listed limits and their spending, always derived from the categories. */
function totalFigures(valued: ReturnType<typeof categoryFigures>[], pending = false) {
  const sum = (pick: (budget: (typeof valued)[number]) => string) => valued.reduce((acc, budget) => acc.plus(pick(budget)), zero);
  const total = figures(sum((b) => b.limit), sum((b) => b.spent), valued.some((b) => b.partial), valued.some((b) => b.outdated));
  if (!pending) return total;
  return { ...total, partial: true, note: [total.note, PENDING_NOTE].filter(Boolean).join(" ") };
}

/** Spending of every category not in `countedIds`, including spending with no category. */
function spendingOutside(currency: string, countedIds: Set<string>, totals: Totals) {
  const idOfKey = (key: string) => key.slice("expense:".length);
  let spent = zero;
  for (const [key, value] of totals.rowTotals) if (!countedIds.has(idOfKey(key!))) spent = spent.plus(value);
  for (const [id, value] of totals.reimbursementsByCategoryId) if (!countedIds.has(id!)) spent = spent.minus(value);
  const touches = (keys: Set<string | null>) =>
    [...keys].some((key) => !countedIds.has(key!.startsWith("expense:") ? idOfKey(key!) : key!));
  const partial = touches(totals.unconverted);
  return { currency, spent: spent.toFixed(), partial, ...joinNotes(partial && PARTIAL_NOTE, touches(totals.outdated) && OUTDATED_NOTE) };
}

/** The local month of `timeZone` as report filters. */
function currentMonth(timeZone: string) {
  const today = localDateOf(new Date(), timeZone);
  const month = `${today.y}-${String(today.m).padStart(2, "0")}`;
  const lastDay = new Date(Date.UTC(today.y, today.m, 0)).getUTCDate();
  const filters: ReportFilters = { timeZone, dateFrom: `${month}-01`, dateTo: `${month}-${lastDay}` };
  return { month, filters };
}

/**
 * The one zone a group's month follows for every viewer: the profile zone of its earliest admin who has one (the creator
 * while still an admin), else UTC.
 */
async function groupTimeZone(groupId: string) {
  const admin = await prisma.groupMember.findFirst({
    where: { groupId, role: "admin", user: { timeZone: { not: null } } },
    orderBy: { createdAt: "asc" },
    select: { user: { select: { timeZone: true } } }
  });
  return admin?.user.timeZone ?? "UTC";
}

/**
 * A group's shared budgets for a member: every member's spending in the group currency. Returns only category names,
 * limits and sums, never anything that identifies a transaction or who made it. A limit stored in another currency is
 * `pending`: not counted and not converted. `total` is null when no limit counts; `currency` and `unbudgeted` are null
 * until the group has a currency.
 */
async function listGroupBudgets(userId: string, groupId: string) {
  const group = await prisma.group.findFirst({
    where: { id: groupId, members: { some: { userId } } },
    select: { currency: true }
  });
  if (!group) throw notFound("Group");
  const { currency } = group;
  const timeZone = await groupTimeZone(groupId);
  const { month, filters } = currentMonth(timeZone);
  if (!currency) return { month, timeZone, currency: null, budgets: [], total: null, unbudgeted: null, spending: null, pending: [] };

  const rows = await prisma.groupCategoryBudget.findMany({
    where: { category: { groupId, type: "expense", isArchived: false, group: { members: { some: { userId } } } } },
    select: { categoryId: true, amount: true, currency: true, category: { select: { name: true, color: true } } },
    orderBy: { category: { name: "asc" } }
  });
  const gaps = { unconverted: new Set<string | null>(), outdated: new Set<string | null>() };
  const totals = {
    ...(await getGroupCategoryTotals(userId, groupId, filters, createDisplayConverter(currency), gaps)),
    ...gaps
  };

  const counted = rows.filter((row) => row.currency === currency);
  const pending = rows
    .filter((row) => row.currency !== currency)
    .map((row) => ({ categoryId: row.categoryId, name: row.category.name, limit: row.amount.toFixed(), currency: row.currency }));
  const valued = counted.map((row) => categoryFigures(row.categoryId, row.amount, totals));
  const budgets = valued.map(({ outdated: _outdated, ...budget }, index) => {
    const row = counted[index]!;
    return { categoryId: row.categoryId, name: row.category.name, color: row.category.color, currency, ...budget };
  });

  return {
    month,
    timeZone,
    currency,
    budgets,
    total: budgets.length ? { currency, ...totalFigures(valued, pending.length > 0) } : null,
    unbudgeted: spendingOutside(currency, new Set(counted.map((row) => row.categoryId)), totals),
    spending: spendingOutside(currency, new Set(), totals),
    pending
  };
}


/**
 * The caller's category budgets with the current local month's progress, or with `groupId` that group's shared budgets
 * (see {@link listGroupBudgets}; `requestedTimeZone` is ignored for a group). Personal `spent` comes from the category report's own calculation, so the two cannot
 * differ. Archived and non-expense categories are left out. `partial` marks a figure that omits an amount with no
 * exchange rate, `note` also says when an outdated price was used; the personal `total` is null unless every budget
 * shares one currency, and `currency` is the one a newly entered limit would be stored in.
 */
export async function listCategoryBudgets(userId: string, requestedTimeZone?: string, groupId?: string) {
  if (groupId) return listGroupBudgets(userId, groupId);
  const { month, filters } = currentMonth(await resolveEffectiveTimeZone(userId, requestedTimeZone));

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

  const valued = rows.map((row) =>
    categoryFigures(row.categoryId, row.monthlyBudget!, totalsByCurrency.get(row.monthlyBudgetCurrency!)!)
  );
  const budgets = valued.map(({ outdated: _outdated, ...budget }, index) => {
    const row = rows[index]!;
    return {
      categoryId: row.categoryId,
      name: row.category.name,
      color: row.category.color,
      currency: row.monthlyBudgetCurrency!,
      ...budget
    };
  });
  const total = currencies.length === 1 ? { currency: currencies[0]!, ...totalFigures(valued) } : null;

  return { month, currency: (user.preferredCurrency || "USD").toUpperCase(), budgets, total };
}
