import { LIST_QUERY_FIELDS } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { createDisplayConverter } from "../../currencies/utils/displayConverter.js";
import { chargedSums } from "../../reports/services/chargedAmount.service.js";
import { reportNotes } from "../../reports/services/read.service.js";
import { prisma } from "../../../db/prisma.js";
import { createSieve } from "../../../db/sieve.js";
import { HttpError, notFound } from "../../../utils/httpError.js";
import { parseQueryParam } from "../../../utils/parseQueryParam.js";
import type { GroupListRecord, GroupsQueryInput } from "../types/groups.types.js";
import { publicizeUsers } from "../../users/utils/publicUser.js";
import { groupInclude, groupListInclude } from "../utils/groupInclude.js";
import { nonCardIncomeWhere } from "../../reports/utils/reportFilters.js";

const groupsSieve = createSieve(prisma.group, {
  fields: LIST_QUERY_FIELDS.groups,
  include: groupListInclude()
});

/** Looks up `userId`'s membership row for `groupId`, or `null` if `groupId` is not given; throws a 404 (same as a missing group) if given but the user isn't a member. */
export async function getGroupMembership(
  userId: string,
  groupId?: string | null
) {
  if (!groupId) return null;

  const member = await prisma.groupMember.findFirst({
    where: { groupId, userId }
  });

  if (!member) {
    throw notFound("Group");
  }

  return member;
}

/** Throws (404, to avoid leaking group existence) unless `userId` is an admin member of `groupId`; pass `db` to run inside a transaction. */
export async function getGroupAdmin(
  userId: string,
  groupId: string,
  db: Prisma.TransactionClient = prisma
) {
  const member = await db.groupMember.findFirst({
    where: { groupId, userId, role: "admin" }
  });

  if (!member) {
    throw new HttpError(404, "Group not found");
  }

  return member;
}

/**
 * Throws unless `categoryId` is an active category of `groupId` that `userId`
 * (a group member) has access to; returns `null` if no `categoryId` is given.
 * `unchanged` skips only the archived checks (category and group) so a record
 * keeps its historical link; membership and access are always enforced.
 */
export async function assertCategory(
  userId: string,
  groupId?: string | null,
  categoryId?: string | null,
  unchanged = false
) {
  if (!categoryId) return null;
  if (!groupId) {
    throw new HttpError(400, "Group category requires a group");
  }

  await getGroupMembership(userId, groupId);

  const category = await prisma.category.findFirst({
    where: {
      id: categoryId,
      groupId,
      ...(unchanged ? {} : { isArchived: false, group: { isArchived: false } }),
      users: { some: { userId } }
    }
  });

  if (!category) {
    throw new HttpError(400, "Group category does not exist or is archived");
  }

  return category;
}

// DSQL can't express `members: { some: { userId } }` (a to-many relation
// filtered by a nested condition — see categories/services/read.service.ts's
// identical comment for the pattern this follows). Membership is resolved
// here, once, via a narrow raw-Prisma id lookup, then folded into the DSQL
// `where` as an ordinary `id in` condition.
async function getVisibleGroupIds(userId: string) {
  const rows = await prisma.group.findMany({
    where: { members: { some: { userId } } },
    select: { id: true }
  });
  return rows.map((row) => row.id);
}

/** Lists groups `userId` belongs to, per a DSQL query. */
export async function listGroups(userId: string, rawQuery: string | undefined) {
  const input = parseQueryParam<GroupsQueryInput>(rawQuery, "groups");
  const visibleIds = await getVisibleGroupIds(userId);
  const scopeCondition = { field: "id", op: "in" as const, value: visibleIds };
  const where = input.where
    ? { and: [scopeCondition, input.where] }
    : scopeCondition;

  const result = await groupsSieve.query<GroupListRecord>({
    where,
    sort: input.sort ?? [{ field: "createdAt", direction: "desc" }]
  });
  return publicizeUsers(result.data);
}

/** Alias of `getGroupById` for the external surfaces (/v1, MCP); both answer a non-member or missing group with 404. */
export const getMemberGroup = (userId: string, groupId: string) => getGroupById(userId, groupId);

/** Fetches one group (its active categories/members) plus its 25 most recent transactions and an income/expense summary for `userId`; requires `userId` to be a member; a non-member or missing group is a 404 so existence doesn't leak. */
export async function getGroupById(userId: string, groupId: string) {
  const member = await prisma.groupMember.findFirst({ where: { groupId, userId }, select: { id: true } });
  if (!member) throw notFound("Group");

  const [group, viewer] = await Promise.all([
    prisma.group.findUnique({
      where: { id: groupId },
      include: {
        ...groupInclude(userId),
        transactions: {
          where: { userId },
          include: {
            account: true,
            category: true,
            providerImportedTransaction: { select: { transactionDate: true } }
          },
          orderBy: { date: "desc" },
          take: 25
        }
      }
    }),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { preferredCurrency: true } })
  ]);

  if (!group) throw notFound("Group");

  const currency = group.currency ?? viewer.preferredCurrency ?? "USD";
  const where: Prisma.TransactionWhereInput = {
    userId,
    groupId,
    isSettlement: false,
    // The rule personal reports use: refunds and other offset income reduce expense; card credits are not income.
    OR: [
      { type: "expense" },
      { type: "income", expenseOffsetCategoryId: { not: null } },
      { type: "income", AND: [nonCardIncomeWhere] }
    ]
  };
  const transactionTotals = await chargedSums(userId, ["type", "expenseOffsetCategoryId"], where, currency);
  const totals = { income: new Prisma.Decimal(0), expense: new Prisma.Decimal(0) };
  const converter = createDisplayConverter(currency);
  for (const row of transactionTotals) {
    if (row.type !== "income" && row.type !== "expense") continue;
    const { value } = await converter.convert(row._sum.amount ?? new Prisma.Decimal(0), row.executionCurrency);
    if (!value) continue;
    if (row.expenseOffsetCategoryId) totals.expense = totals.expense.minus(value);
    else totals[row.type] = totals[row.type].plus(value);
  }
  const summary = { totalIncome: totals.income.toNumber(), totalExpenses: totals.expense.toNumber() };

  return {
    ...publicizeUsers(group),
    summary: {
      ...summary,
      currency,
      balance: totals.income.minus(totals.expense).toNumber(),
      ...(await reportNotes(converter, where))
    }
  };
}
