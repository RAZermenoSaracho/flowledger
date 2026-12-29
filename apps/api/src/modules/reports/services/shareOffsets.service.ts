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
const chargedSelect = { amount: true, executionCurrency: true, accountAmount: true, account: { select: { currency: true } } } as const;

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
  const converted = await Promise.all(
    (row.sharedExpense?.participants ?? []).map((share) => {
      const counted = prorate(share, row, converter.currency);
      return converter.convert(counted.shareAmount, counted.currency);
    })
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
 * The user's own accepted shares of other people's records, filtered like their transactions: `where.categoryId`
 * matches the category they chose for the share; date and Group match the shared record. Shared card income is left
 * out, as it is for its owner.
 */
async function getOwnShares(where: Prisma.TransactionWhereInput) {
  const { userId, categoryId, ...record } = where;
  const shares = await prisma.sharedExpenseParticipant.findMany({
    where: {
      ...acceptedShare,
      userId: userId as string,
      categoryId: categoryId as Prisma.SharedExpenseParticipantWhereInput["categoryId"],
      sharedExpense: {
        ownerUserId: { not: userId as string },
        transaction: {
          is: { ...record, AND: [{ OR: [{ type: "expense" }, nonCardIncomeWhere, { expenseOffsetCategoryId: { not: null } }] }] }
        }
      }
    },
    select: {
      shareAmount: true,
      currency: true,
      categoryId: true,
      sharedExpense: { select: { transaction: { select: { type: true, date: true, expenseOffsetCategoryId: true } } } }
    }
  });
  return shares.map(({ sharedExpense, ...share }) => {
    const { type, date, expenseOffsetCategoryId } = sharedExpense.transaction!;
    return asOffset({ ...share, type, date }, Boolean(expenseOffsetCategoryId));
  });
}

/**
 * Accepted shares as per-category, per-currency amounts to take off the net figure, `expense` for net expenses and
 * `income` for net income: positive for others' shares of the records matched by `where` (the record's category), and
 * negative for the user's own shares of other people's records (the category they chose). A share keeps its own currency
 * and lands on the record's date, whenever it is accepted or paid.
 */
export async function getAcceptedShareRows(where: Prisma.TransactionWhereInput, target: string) {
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
      sharedExpense: { select: { transaction: { select: { type: true, categoryId: true, expenseOffsetCategoryId: true, ...chargedSelect } } } }
    }
  });
  const shares = [
    ...others.map(({ sharedExpense, ...share }) => {
      const record = sharedExpense.transaction!;
      const { type, categoryId, expenseOffsetCategoryId } = record;
      return asOffset({ ...prorate(share, record, target), type, categoryId: expenseOffsetCategoryId ?? categoryId }, Boolean(expenseOffsetCategoryId));
    }),
    ...(await getOwnShares(where)).map((share) => ({ ...share, shareAmount: share.shareAmount.negated() }))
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
    (await getOwnShares(where)).map(async ({ type, date, categoryId, currency, shareAmount }) => {
      const { value } = await converter.convert(shareAmount, currency);
      if (!value) return [];
      return [{ type, date, categoryId, currency, amount: new Prisma.Decimal(0), acceptedShares: value.negated() }];
    })
  );
  return rows.flat();
}
