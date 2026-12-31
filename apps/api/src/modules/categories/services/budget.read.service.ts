import { localDateOf } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";
import { createDisplayConverter, type DisplayConverter } from "../../currencies/utils/displayConverter.js";
import { notFound } from "../../../utils/httpError.js";
import { hasUnknownAccountCurrency } from "../../reports/services/chargedAmount.service.js";
import { getCategoryTotals, getGroupCategoryTotals } from "../../reports/services/read.service.js";
import { baseReportWhere, dateRangeWhere } from "../../reports/utils/reportFilters.js";
import type { ReportFilters } from "@flowledger/shared";

const PARTIAL_NOTE = "Partial figure: amounts without an exchange rate are not included.";
const UNDATED_NOTE = "Partial figure: shares with an unknown date are not included.";
const OUTDATED_NOTE = "Includes amounts converted with an outdated price.";
const PENDING_NOTE = "Incomplete: limits in another currency are not counted until they are set again.";
const zero = new Prisma.Decimal(0);

const joinNotes = (...notes: (string | false)[]) => {
  const note = notes.filter(Boolean).join(" ");
  return note ? { note } : {};
};

const disclosed = (lost: boolean) => (lost ? (["deleted_account_currency_unknown"] as const) : []);

/** A spent figure, `null` when an amount has no rate and nothing could be converted: unknown is never zero. */
function knownSpent(spent: Prisma.Decimal, partial: boolean, converted: boolean) {
  return partial && !converted ? null : spent;
}

// Amounts leave as exact decimal strings; a partial or outdated figure also says so in words.
function figures(limit: Prisma.Decimal, spent: Prisma.Decimal | null, partial: boolean, outdated: boolean, undated = false) {
  return {
    limit: limit.toFixed(),
    spent: spent?.toFixed() ?? null,
    remaining: spent ? limit.minus(spent).toFixed() : null,
    // Rounded down so the figure never reads 100 before the limit is reached.
    percent: spent ? spent.div(limit).times(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN) : null,
    partial: partial || undated,
    ...joinNotes(partial && PARTIAL_NOTE, undated && UNDATED_NOTE, outdated && OUTDATED_NOTE)
  };
}

type Totals = Pick<Awaited<ReturnType<typeof getCategoryTotals>>, "rowTotals" | "reimbursementsByCategoryId"> & {
  /** Says which categories lost a share with an unknown date; a Group total, which counts no shares, has none. */
  converter?: DisplayConverter;
  unconverted: Set<string | null>;
  outdated: Set<string | null>;
};

/** One category's figures from the per-category totals. */
function categoryFigures(categoryId: string, limit: Prisma.Decimal, totals: Totals) {
  const key = `expense:${categoryId}`;
  const spent = (totals.rowTotals.get(key) ?? zero).minus(totals.reimbursementsByCategoryId.get(categoryId) ?? zero);
  const outdated = totals.outdated.has(key) || totals.outdated.has(categoryId);
  const partial = totals.unconverted.has(key) || totals.unconverted.has(categoryId);
  const converted = totals.rowTotals.has(key) || totals.reimbursementsByCategoryId.has(categoryId);
  const undated = totals.converter?.undatedIn(categoryId) ?? false;
  return { ...figures(limit, knownSpent(spent, partial, converted), partial, outdated, undated), outdated, converted, unconverted: partial };
}

/** The sum of the listed limits and their spending, always derived from the categories. */
function totalFigures(valued: ReturnType<typeof categoryFigures>[], pending = false, undated = false) {
  const sum = (pick: (budget: (typeof valued)[number]) => string) => valued.reduce((acc, budget) => acc.plus(pick(budget)), zero);
  const unrated = valued.some((b) => b.spent === null);
  const spent = knownSpent(sum((b) => b.spent ?? "0"), unrated, valued.some((b) => b.converted));
  const total = figures(sum((b) => b.limit), spent, valued.some((b) => b.unconverted), valued.some((b) => b.outdated), undated);
  if (!pending) return total;
  return { ...total, partial: true, note: [total.note, PENDING_NOTE].filter(Boolean).join(" ") };
}

/** Spending of every category not in `countedIds`, including spending with no category. */
export function spendingOutside(currency: string, countedIds: Set<string>, totals: Totals) {
  const idOfKey = (key: string) => key.slice("expense:".length);
  let spent = zero;
  let converted = false;
  for (const [key, value] of totals.rowTotals) {
    if (countedIds.has(idOfKey(key!))) continue;
    spent = spent.plus(value);
    converted = true;
  }
  for (const [id, value] of totals.reimbursementsByCategoryId) {
    if (countedIds.has(id!)) continue;
    spent = spent.minus(value);
    converted = true;
  }
  const touches = (keys: Set<string | null>) =>
    [...keys].some((key) => !countedIds.has(key!.startsWith("expense:") ? idOfKey(key!) : key!));
  const partial = touches(totals.unconverted);
  return { currency, spent: knownSpent(spent, partial, converted)?.toFixed() ?? null, partial, ...joinNotes(partial && PARTIAL_NOTE, touches(totals.outdated) && OUTDATED_NOTE) };
}

/**
 * One net-expense line per Group category the month's totals touch, unrated amounts included. A Group the user left
 * keeps its amounts but none of its current names.
 */
async function groupSpending(userId: string, currency: string, totals: Totals) {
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
    const undated = totals.converter?.undatedIn(category.id) ?? false;
    const note = [partial && PARTIAL_NOTE, undated && UNDATED_NOTE, (totals.outdated.has(key) || totals.outdated.has(category.id)) && OUTDATED_NOTE]
      .filter(Boolean)
      .join(" ");
    return {
      categoryId: category.id,
      ...(category.group!.members.length
        ? { name: category.name, color: category.color, groupId: category.group!.id, groupName: category.group!.name }
        : { name: "Former group", color: null, groupId: null, groupName: "" }),
      currency,
      spent:
        knownSpent(
          (totals.rowTotals.get(key) ?? zero).minus(totals.reimbursementsByCategoryId.get(category.id) ?? zero),
          partial,
          totals.rowTotals.has(key) || totals.reimbursementsByCategoryId.has(category.id)
        )?.toFixed() ?? null,
      partial: partial || undated,
      ...(note ? { note } : {})
    };
  });
}

/** The local month of `timeZone` as report filters. */
export function currentMonth(timeZone: string) {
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
export async function groupTimeZone(groupId: string) {
  const admin = await prisma.groupMember.findFirst({
    where: { groupId, role: "admin", user: { timeZone: { not: null } } },
    orderBy: { createdAt: "asc" },
    select: { user: { select: { timeZone: true } } }
  });
  return admin?.user.timeZone ?? "UTC";
}

/** The limits of the group's active expense categories, for a member. */
export function groupBudgetRows(userId: string, groupId: string) {
  return prisma.groupCategoryBudget.findMany({
    where: { category: { groupId, type: "expense", isArchived: false, group: { members: { some: { userId } } } } },
    select: { categoryId: true, amount: true, currency: true, category: { select: { name: true, color: true } } },
    orderBy: { category: { name: "asc" } }
  });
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
  if (!currency) return { month, timeZone, currency: null, budgets: [], total: null, unbudgeted: null, spending: null, pending: [], disclosures: [] };

  const rows = await groupBudgetRows(userId, groupId);
  const gaps = { unconverted: new Set<string | null>(), outdated: new Set<string | null>() };
  const date = dateRangeWhere(filters);
  const totals = {
    ...(await getGroupCategoryTotals(userId, groupId, filters, createDisplayConverter(currency), gaps)),
    ...gaps
  };

  const counted = rows.filter((row) => row.currency === currency);
  const pending = rows
    .filter((row) => row.currency !== currency)
    .map((row) => ({ categoryId: row.categoryId, name: row.category.name, limit: row.amount.toFixed(), currency: row.currency }));
  const valued = counted.map((row) => categoryFigures(row.categoryId, row.amount, totals));
  const budgets = valued.map(({ outdated: _outdated, converted: _converted, ...budget }, index) => {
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
    pending,
    // Every member's records feed the Group figures; the caveat names none of them.
    disclosures: disclosed(
      await hasUnknownAccountCurrency(
        { groupId, isSettlement: false, ...(date ? { date } : {}) },
        currency
      )
    )
  };
}


/**
 * The caller's category budgets with the current local month's progress, or with `groupId` that group's shared budgets
 * (see {@link listGroupBudgets}; `requestedTimeZone` is ignored for a group). Personal `spent` comes from the category
 * report's own calculation, so the two cannot differ. Archived, group and non-expense categories are left out;
 * `groupSpending` lists, without limits, the user's own net expense of the month in Group categories (their expenses and
 * accepted shares), in `currency`. `partial` marks a figure that omits an amount with no exchange rate, `note` also says
 * when an outdated price was used; `undatedShares` lists shares left out because their date is unknown, as reports do,
 * and marks the affected lines and the total partial; the personal `total` is null unless every budget shares one
 * currency, and `currency` is the one a newly entered limit would be stored in.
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
  const preferred = (user.preferredCurrency || "USD").toUpperCase();
  const currencies = [...new Set([...rows.map((row) => row.monthlyBudgetCurrency!), preferred])];
  const totalsByCurrency = new Map(
    await Promise.all(
      currencies.map(async (currency) => {
        const gaps = { unconverted: new Set<string | null>(), outdated: new Set<string | null>() };
        const converter = createDisplayConverter(currency);
        const totals = await getCategoryTotals(userId, filters, converter, gaps);
        return [currency, { ...totals, ...gaps, converter }] as const;
      })
    )
  );

  const valued = rows.map((row) =>
    categoryFigures(row.categoryId, row.monthlyBudget!, totalsByCurrency.get(row.monthlyBudgetCurrency!)!)
  );
  const budgets = valued.map(({ outdated: _outdated, converted: _converted, unconverted: _unconverted, ...budget }, index) => {
    const row = rows[index]!;
    return {
      categoryId: row.categoryId,
      name: row.category.name,
      color: row.category.color,
      currency: row.monthlyBudgetCurrency!,
      ...budget
    };
  });
  // Every converter saw the same shares, so any one of them lists what the dated figures had to leave out.
  const undatedShares = totalsByCurrency.get(preferred)!.converter.notes().undatedShares;
  const limitCurrencies = [...new Set(budgets.map((budget) => budget.currency))];
  const total = limitCurrencies.length === 1 ? { currency: limitCurrencies[0]!, ...totalFigures(valued, false, Boolean(undatedShares)) } : null;

  const spending = await groupSpending(userId, preferred, totalsByCurrency.get(preferred)!);
  // The same disclosure as the reports, for the records each currency's figures convert.
  const lost = await Promise.all(
    currencies.map((currency) => {
      const ids = [
        ...rows.filter((row) => row.monthlyBudgetCurrency === currency).map((row) => row.categoryId),
        ...(currency === preferred ? spending.map((line) => line.categoryId) : [])
      ];
      return hasUnknownAccountCurrency(
        { AND: [baseReportWhere(userId, filters), { OR: [{ categoryId: { in: ids } }, { expenseOffsetCategoryId: { in: ids } }] }] },
        currency
      );
    })
  );

  return { month, currency: preferred, budgets, total, groupSpending: spending, disclosures: disclosed(lost.some(Boolean)), ...(undatedShares ? { undatedShares } : {}) };
}
