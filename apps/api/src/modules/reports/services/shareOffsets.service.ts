import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import type { DisplayConverter } from "../../currencies/utils/displayConverter.js";
import { nonCardIncomeWhere } from "../utils/reportFilters.js";

/** The shares that reduce an expense: accepted by the participant (manual participants always are). */
const acceptedShare = { acceptance: "accepted" } satisfies Prisma.SharedExpenseParticipantWhereInput;

/**
 * Matches (with `is`) or excludes (with `isNot`) a settlement of a share of an expense that still exists. Its income
 * never counts again as net income or reimbursement, whatever later happens to the share; once the expense or the
 * sharing is deleted nothing is deducted, so the income is an ordinary record again.
 */
export const repaidShareWhere = {
  sharedExpenseParticipant: { sharedExpense: { transaction: { is: { type: "expense" } } } }
} satisfies Prisma.SettlementRequestWhereInput;

const settlementSelect = {
  amount: true,
  sharedExpenseParticipant: {
    select: { currency: true, sharedExpense: { select: { transaction: { select: { type: true } } } } }
  }
} satisfies Prisma.SettlementRequestSelect;

/** Transaction relations {@link shareAmounts} needs. */
export const shareSelect = {
  sharedExpense: { select: { participants: { where: acceptedShare, select: { shareAmount: true, currency: true } } } },
  creditorSettlementRequest: { select: settlementSelect }
} satisfies Prisma.TransactionSelect;

type ShareRelations = Prisma.TransactionGetPayload<{ select: typeof shareSelect }>;

/**
 * For one row read with {@link shareSelect}, in the converter's currency: `acceptedShares` of an expense, and on a
 * settlement income the `repaidAmount` that is not income again, at most what was settled (`amount` is the row's own
 * converted amount). A share with no rate is left out and recorded by the converter.
 */
export async function shareAmounts(
  type: string,
  relations: Partial<ShareRelations>,
  amount: Prisma.Decimal,
  converter: DisplayConverter
) {
  const shares = type === "expense" ? (relations.sharedExpense?.participants ?? []) : [];
  const converted = await Promise.all(shares.map((share) => converter.convert(share.shareAmount, share.currency)));
  const acceptedShares = converted.reduce((total, { value }) => (value ? total.plus(value) : total), new Prisma.Decimal(0));

  const request = relations.creditorSettlementRequest;
  if (request?.sharedExpenseParticipant.sharedExpense.transaction?.type !== "expense") return { acceptedShares };
  const settled = await converter.convert(request.amount, request.sharedExpenseParticipant.currency);
  // With no rate for the settled currency the whole income is held back, so nothing is counted twice.
  return { acceptedShares, repaidAmount: settled.value ? Prisma.Decimal.min(amount, settled.value) : amount };
}

/**
 * Settlement incomes matched by `where`, each split in the converter's currency into the `excluded` part (up to the
 * settled amount) and the `excess`, which stays ordinary income.
 */
export async function getRepayments(where: Prisma.TransactionWhereInput, converter: DisplayConverter) {
  const requests = await prisma.settlementRequest.findMany({
    where: {
      ...repaidShareWhere,
      creditorTransaction: { is: { ...where, type: "income", AND: [nonCardIncomeWhere] } }
    },
    select: { ...settlementSelect, creditorTransaction: { select: { categoryId: true, amount: true, executionCurrency: true } } }
  });

  const rows = await Promise.all(
    requests.map(async ({ creditorTransaction, ...request }) => {
      const { categoryId, amount, executionCurrency } = creditorTransaction!;
      const { value } = await converter.convert(amount, executionCurrency);
      if (!value) return [];
      const { repaidAmount } = await shareAmounts("income", { creditorSettlementRequest: request }, value, converter);
      return [{ categoryId, excluded: repaidAmount!, excess: value.minus(repaidAmount!) }];
    })
  );
  return rows.flat();
}

/**
 * Accepted shares of the expenses matched by `where`, as reimbursement buckets per expense category and currency, so a
 * share lands on the expense's own date and category, in the share's currency, whenever it is accepted or paid.
 */
export async function getAcceptedShareRows(where: Prisma.TransactionWhereInput) {
  const shares = await prisma.sharedExpenseParticipant.findMany({
    where: { ...acceptedShare, sharedExpense: { transaction: { is: { ...where, type: "expense" } } } },
    select: {
      shareAmount: true,
      currency: true,
      sharedExpense: { select: { transaction: { select: { categoryId: true } } } }
    }
  });

  const buckets = new Map<string, { categoryId: string | null; executionCurrency: string; amount: Prisma.Decimal }>();
  for (const share of shares) {
    const { categoryId } = share.sharedExpense.transaction!;
    // The share keeps the currency it was proposed in, even after the expense's currency is edited.
    const executionCurrency = share.currency;
    const key = `${categoryId}:${executionCurrency}`;
    const amount = (buckets.get(key)?.amount ?? new Prisma.Decimal(0)).plus(share.shareAmount);
    buckets.set(key, { categoryId, executionCurrency, amount });
  }

  return [...buckets.values()].map(({ categoryId, executionCurrency, amount }) => ({
    expenseOffsetCategoryId: categoryId,
    executionCurrency,
    _sum: { amount }
  }));
}
