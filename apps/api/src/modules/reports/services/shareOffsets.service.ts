import { Prisma } from "@prisma/client";
import { currencyFractionDigits } from "@flowledger/shared";
import { prisma } from "../../../db/prisma.js";
import type { DisplayConverter } from "../../currencies/utils/displayConverter.js";
import { nonCardIncomeWhere } from "../utils/reportFilters.js";
import { chargedAmount } from "./chargedAmount.service.js";

/** The shares that count: accepted by the participant (manual participants always are). */
const acceptedShare = { acceptance: "accepted" } satisfies Prisma.SharedExpenseParticipantWhereInput;

type ChargedRecord = Parameters<typeof chargedAmount>[0];

/** The record fields that say which amount its owner counts. */
const chargedSelect = {
  amount: true,
  executionCurrency: true,
  accountAmount: true,
  deletedAccountCurrency: true,
  account: { select: { currency: true } }
} as const;

/**
 * The owner's view of another participant's share: when the record counts its exact applied amount in `currency`
 * ({@link chargedAmount}), the share is the same fraction of that amount. Participants view their own share unchanged.
 */
function prorate<T extends { shareAmount: Prisma.Decimal; currency: string }>(share: T, record: ChargedRecord, currency: string): T {
  const charged = chargedAmount(record, currency);
  if (charged.from === record.executionCurrency || share.currency !== record.executionCurrency) return share;
  const shareAmount = share.shareAmount.times(charged.amount).dividedBy(record.amount).toDecimalPlaces(currencyFractionDigits(currency));
  return { ...share, shareAmount, currency: charged.from };
}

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
export async function shareAmounts(row: ChargedRecord & Partial<ShareRelations>, converter: DisplayConverter) {
  const sums = new Map<string, Prisma.Decimal>();
  for (const share of row.sharedExpense?.participants ?? []) {
    const { currency, shareAmount } = prorate(share, row, converter.currency);
    sums.set(currency, (sums.get(currency) ?? new Prisma.Decimal(0)).plus(shareAmount));
  }
  const converted = await Promise.all([...sums].map(([currency, sum]) => converter.convert(sum, currency)));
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
export async function getOwnShares(where: Prisma.TransactionWhereInput, converter: DisplayConverter) {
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
    // A caller that asks for one record type gets no removed record of another, dated or not.
    originType: (record.type ?? { in: ["expense", "income"] }) as Prisma.SharedExpenseWhereInput["originType"],
    originGroupId: record.groupId as Prisma.SharedExpenseWhereInput["originGroupId"],
    // Null (removed before this was stored) still counts: nothing says it was on a card.
    OR: [{ originCardIncome: null }, { originCardIncome: false }]
  } satisfies Prisma.SharedExpenseWhereInput;
  const select = {
    id: true,
    shareAmount: true,
    currency: true,
    categoryId: true,
    sharedExpense: {
      select: {
        id: true,
        title: true,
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
  return shares.map(({ sharedExpense, id, ...share }) => {
    const type = sharedExpense.transaction?.type ?? sharedExpense.originType!;
    const date = sharedExpense.transaction?.date ?? sharedExpense.originDate;
    const refund = sharedExpense.transaction
      ? Boolean(sharedExpense.transaction.expenseOffsetCategoryId)
      : refundCategories.has(sharedExpense.originCategoryId!);
    const entry = { id, sharedExpenseId: sharedExpense.id, name: sharedExpense.title, date, amount: share.shareAmount, currency: share.currency };
    return asOffset({ ...share, type, date, record: entry }, refund);
  });
}

/**
 * Every accepted share behind {@link getAcceptedShareRows}, with the record the viewer may open. `shareAmount` is the
 * counted amount in `currency`, negated for a refund's share; `own` marks the viewer's share of another's record.
 */
export async function getShareEntries(where: Prisma.TransactionWhereInput, converter: DisplayConverter) {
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
              // `null` asks for Uncategorized, where no refund belongs.
              { type: "income", expenseOffsetCategoryId: categoryId === null ? { in: [] } : (categoryId ?? { not: null }) }
            ]
          }
        }
      }
    },
    select: {
      id: true,
      participantName: true,
      shareAmount: true,
      currency: true,
      sharedExpense: {
        select: {
          id: true,
          title: true,
          transaction: { select: { id: true, type: true, categoryId: true, expenseOffsetCategoryId: true, date: true, ...chargedSelect } }
        }
      }
    }
  });
  return [
    ...others.map(({ sharedExpense, id, participantName, ...share }) => {
      const source = sharedExpense.transaction!;
      const { type, categoryId, expenseOffsetCategoryId, date } = source;
      const entry = {
        ...prorate(share, source, converter.currency),
        type,
        categoryId: expenseOffsetCategoryId ?? categoryId,
        own: false,
        transactionId: source.id as string | undefined,
        record: {
          id,
          sharedExpenseId: sharedExpense.id,
          name: `${sharedExpense.title} · ${participantName}`,
          date,
          amount: share.shareAmount,
          currency: share.currency
        }
      };
      return asOffset(entry, Boolean(expenseOffsetCategoryId));
    }),
    ...(await getOwnShares(where, converter)).map((share) => ({ ...share, own: true, transactionId: undefined }))
  ];
}

/**
 * Accepted shares as per-category, per-currency amounts to take off the net figure, `expense` for net expenses and
 * `income` for net income: positive for others' shares of the records matched by `where` (the record's category), and
 * negative for the user's own shares of other people's records (the category they chose). A share keeps its own currency
 * and lands on the record's date, whenever it is accepted or paid. Others' and own shares stay in separate rows, so each
 * sum is converted once and the records behind it add up to the total exactly.
 */
export async function getAcceptedShareRows(where: Prisma.TransactionWhereInput, converter: DisplayConverter) {
  const shares = (await getShareEntries(where, converter)).map((share) =>
    share.own ? { ...share, shareAmount: share.shareAmount.negated() } : share
  );

  const buckets = new Map<string, { type: string; categoryId: string | null; executionCurrency: string; amount: Prisma.Decimal; line: "others" | "own" }>();
  for (const { type, categoryId, currency: executionCurrency, shareAmount, own } of shares) {
    const key = `${type}:${categoryId}:${executionCurrency}:${own}`;
    const amount = (buckets.get(key)?.amount ?? new Prisma.Decimal(0)).plus(shareAmount);
    buckets.set(key, { type, categoryId, executionCurrency, amount, line: own ? "own" : "others" });
  }
  const rows = [...buckets.values()];
  return {
    expense: rows
      .filter((row) => row.type === "expense")
      .map(({ categoryId, executionCurrency, amount, line }) => ({ expenseOffsetCategoryId: categoryId, executionCurrency, line, _sum: { amount } })),
    income: rows
      .filter((row) => row.type === "income")
      .map(({ categoryId, executionCurrency, amount, line }) => ({ categoryId, executionCurrency, line, _sum: { amount } }))
  };
}

/**
 * {@link getShareEntries} as cashflow rows: no amount of their own, only the accepted share, negative for the user's own
 * share of another's record. A share with no stored date has no month, so the converter is told instead.
 */
export async function getShareCashflowRows(where: Prisma.TransactionWhereInput, converter: DisplayConverter) {
  return (await getShareEntries(where, converter)).flatMap(({ type, categoryId, currency, shareAmount, own, record, transactionId }) => {
    if (!record.date) {
      converter.addUndated(shareAmount, currency, categoryId);
      return [];
    }
    const acceptedShares = own ? shareAmount.negated() : shareAmount;
    return [{ type, date: record.date, categoryId, currency, amount: new Prisma.Decimal(0), acceptedShares, own, transactionId }];
  });
}
