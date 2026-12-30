import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import type { DisplayConverter } from "../../currencies/utils/displayConverter.js";
import { nonCardIncomeWhere } from "../utils/reportFilters.js";

/** The shares that count: accepted by the participant (manual participants always are). */
const acceptedShare = { acceptance: "accepted" } satisfies Prisma.SharedExpenseParticipantWhereInput;

/** Transaction relations {@link shareAmounts} needs. */
export const shareSelect = {
  sharedExpense: { select: { participants: { where: acceptedShare, select: { shareAmount: true, currency: true } } } }
} satisfies Prisma.TransactionSelect;

type ShareRelations = Prisma.TransactionGetPayload<{ select: typeof shareSelect }>;

/**
 * The other participants' accepted shares of one row read with {@link shareSelect}, in the converter's currency: they
 * come off an expense's net expense, or a shared income's net income. A share with no rate is left out and recorded by
 * the converter.
 */
export async function shareAmounts(relations: Partial<ShareRelations>, converter: DisplayConverter) {
  const converted = await Promise.all(
    (relations.sharedExpense?.participants ?? []).map((share) => converter.convert(share.shareAmount, share.currency))
  );
  return converted.reduce((total, { value }) => (value ? total.plus(value) : total), new Prisma.Decimal(0));
}

/**
 * A share of a refund (income with an expense-offset category) is not income: it moves expense reimbursement from the
 * owner to the participant, so it becomes a negated expense share.
 */
function asOffset<T extends { type: string; categoryId: string | null; shareAmount: Prisma.Decimal }>(share: T, refund: boolean) {
  return refund ? { ...share, type: "expense" as const, shareAmount: share.shareAmount.negated() } : share;
}

/**
 * The stored categories of removed incomes that are expense categories: those records were refunds (see
 * `deleteTransactionInTx`).
 */
async function removedRefundCategories(records: { originType: string | null; originCategoryId: string | null }[]) {
  const ids = records.flatMap((record) => (record.originType === "income" && record.originCategoryId ? [record.originCategoryId] : []));
  // ponytail: deleting that expense category later turns the share into an income share; a stored flag would fix it.
  const rows = ids.length ? await prisma.category.findMany({ where: { id: { in: ids }, type: "expense" }, select: { id: true } }) : [];
  return new Set(rows.map((row) => row.id));
}

/**
 * The user's own accepted shares of other people's records, filtered like their transactions: `where.categoryId`
 * matches the category they chose for the share; date and Group match the shared record, or what was stored when it was
 * removed. Shared card income is left out, as it is for its owner. A share whose record was removed before its date was
 * stored has `date: null`; a date filter leaves it out and `converter` is told how much.
 */
async function getOwnShares(where: Prisma.TransactionWhereInput, converter: DisplayConverter) {
  const { userId, categoryId, ...record } = where;
  const own = {
    ...acceptedShare,
    userId: userId as string,
    categoryId: categoryId as Prisma.SharedExpenseParticipantWhereInput["categoryId"]
  };
  const ownerUserId = { not: userId as string };
  const removed = {
    ownerUserId,
    transactionId: null,
    originType: { in: ["expense", "income"] },
    originGroupId: record.groupId as Prisma.SharedExpenseWhereInput["originGroupId"],
    // Null (removed before this was stored) still counts: nothing says it was on a card.
    OR: [{ originCardIncome: null }, { originCardIncome: false }]
  } satisfies Prisma.SharedExpenseWhereInput;
  const select = {
    shareAmount: true,
    currency: true,
    categoryId: true,
    sharedExpense: {
      select: {
        originType: true,
        originDate: true,
        originCategoryId: true,
        transaction: { select: { type: true, date: true, expenseOffsetCategoryId: true } }
      }
    }
  } satisfies Prisma.SharedExpenseParticipantSelect;
  const shares = await prisma.sharedExpenseParticipant.findMany({
    where: {
      ...own,
      OR: [
        {
          sharedExpense: {
            ownerUserId,
            transaction: {
              is: { ...record, AND: [{ OR: [{ type: "expense" }, nonCardIncomeWhere, { expenseOffsetCategoryId: { not: null } }] }] }
            }
          }
        },
        { sharedExpense: { ...removed, originDate: record.date as Prisma.SharedExpenseWhereInput["originDate"] } }
      ]
    },
    select
  });
  if (record.date) {
    const unknown = await prisma.sharedExpenseParticipant.findMany({
      where: { ...own, shareAmount: { gt: 0 }, sharedExpense: { ...removed, originDate: null } },
      select: { shareAmount: true, currency: true, categoryId: true }
    });
    unknown.forEach((share) => converter.addUndated(share.shareAmount, share.currency, share.categoryId));
  }
  const refundCategories = await removedRefundCategories(shares.map((share) => share.sharedExpense));
  return shares.map(({ sharedExpense, ...share }) => {
    const type = sharedExpense.transaction?.type ?? sharedExpense.originType!;
    const date = sharedExpense.transaction?.date ?? sharedExpense.originDate;
    const refund = sharedExpense.transaction
      ? Boolean(sharedExpense.transaction.expenseOffsetCategoryId)
      : refundCategories.has(sharedExpense.originCategoryId!);
    return asOffset({ ...share, type, date }, refund);
  });
}

/**
 * Accepted shares as per-category, per-currency amounts to take off the net figure, `expense` for net expenses and
 * `income` for net income: positive for others' shares of the records matched by `where` (the record's category), and
 * negative for the user's own shares of other people's records (the category they chose). A share keeps its own currency
 * and lands on the record's date, whenever it is accepted or paid.
 */
export async function getAcceptedShareRows(where: Prisma.TransactionWhereInput, converter: DisplayConverter) {
  // A refund's share belongs to its expense-offset category, every other share to the record's own category.
  const { categoryId, ...record } = where;
  const others = await prisma.sharedExpenseParticipant.findMany({
    where: {
      ...acceptedShare,
      sharedExpense: {
        transaction: {
          is: {
            ...record,
            OR: [
              { type: "expense", categoryId },
              { type: "income", expenseOffsetCategoryId: null, categoryId, AND: [nonCardIncomeWhere] },
              { type: "income", expenseOffsetCategoryId: categoryId ?? { not: null } }
            ]
          }
        }
      }
    },
    select: {
      shareAmount: true,
      currency: true,
      sharedExpense: { select: { transaction: { select: { type: true, categoryId: true, expenseOffsetCategoryId: true } } } }
    }
  });
  const shares = [
    ...others.map(({ sharedExpense, ...share }) => {
      const { type, categoryId, expenseOffsetCategoryId } = sharedExpense.transaction!;
      return asOffset({ ...share, type, categoryId: expenseOffsetCategoryId ?? categoryId }, Boolean(expenseOffsetCategoryId));
    }),
    ...(await getOwnShares(where, converter)).map((share) => ({ ...share, shareAmount: share.shareAmount.negated() }))
  ];

  const buckets = new Map<string, { type: string; categoryId: string | null; executionCurrency: string; amount: Prisma.Decimal }>();
  for (const { type, categoryId, currency: executionCurrency, shareAmount } of shares) {
    const key = `${type}:${categoryId}:${executionCurrency}`;
    const amount = (buckets.get(key)?.amount ?? new Prisma.Decimal(0)).plus(shareAmount);
    buckets.set(key, { type, categoryId, executionCurrency, amount });
  }
  const rows = [...buckets.values()];
  return {
    expense: rows
      .filter((row) => row.type === "expense")
      .map(({ categoryId, executionCurrency, amount }) => ({ expenseOffsetCategoryId: categoryId, executionCurrency, _sum: { amount } })),
    income: rows
      .filter((row) => row.type === "income")
      .map(({ categoryId, executionCurrency, amount }) => ({ categoryId, executionCurrency, _sum: { amount } }))
  };
}

/** The user's own accepted shares as cashflow rows: no gross amount, and a negative share that raises the net figure. */
export async function getOwnShareCashflowRows(where: Prisma.TransactionWhereInput, converter: DisplayConverter) {
  const rows = await Promise.all(
    (await getOwnShares(where, converter)).map(async ({ type, date, categoryId, currency, shareAmount }) => {
      // Cashflow is by month: an unknown date has no row.
      if (!date) {
        converter.addUndated(shareAmount, currency, categoryId);
        return [];
      }
      const { value } = await converter.convert(shareAmount, currency);
      if (!value) return [];
      return [{ type, date, categoryId, currency, amount: new Prisma.Decimal(0), acceptedShares: value.negated() }];
    })
  );
  return rows.flat();
}
