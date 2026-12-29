import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";

/** The shares that reduce an expense: accepted by the participant (manual participants always are). */
const acceptedShare = { acceptance: "accepted" } satisfies Prisma.SharedExpenseParticipantWhereInput;

/**
 * Matches (with `is`) or excludes (with `isNot`) the income of a settlement that repays a share already deducted from
 * its expense. It stays matched after a reversal, because the share stays accepted and deducted; once the expense or the
 * sharing is deleted nothing is deducted, so the income is an ordinary record again.
 */
export const repaidShareWhere = {
  sharedExpenseParticipant: { ...acceptedShare, sharedExpense: { transaction: { is: { type: "expense" } } } }
} satisfies Prisma.SettlementRequestWhereInput;

/** Transaction relations {@link shareFields} needs. */
export const shareSelect = {
  sharedExpense: { select: { participants: { where: acceptedShare, select: { shareAmount: true } } } },
  creditorSettlementRequest: {
    select: {
      sharedExpenseParticipant: {
        select: { acceptance: true, sharedExpense: { select: { transaction: { select: { type: true } } } } }
      }
    }
  }
} satisfies Prisma.TransactionSelect;

type ShareRelations = Prisma.TransactionGetPayload<{ select: typeof shareSelect }>;

const sumShares = (shares: { shareAmount: Prisma.Decimal }[]) =>
  shares.reduce((total, share) => total.plus(share.shareAmount), new Prisma.Decimal(0));

/** For one row read with {@link shareSelect}: what others accepted of this expense, and whether this income repays a deducted share. */
export function shareFields(type: string, relations: Partial<ShareRelations>) {
  const repaid = relations.creditorSettlementRequest?.sharedExpenseParticipant;
  return {
    acceptedShares: type === "expense" ? sumShares(relations.sharedExpense?.participants ?? []) : new Prisma.Decimal(0),
    repaysShare: repaid?.acceptance === "accepted" && repaid.sharedExpense.transaction?.type === "expense"
  };
}

/**
 * Accepted shares of the expenses matched by `where`, as reimbursement buckets per expense category and currency, so a
 * share lands on the expense's own date, category and currency whenever it is accepted or paid.
 */
export async function getAcceptedShareRows(where: Prisma.TransactionWhereInput) {
  const shares = await prisma.sharedExpenseParticipant.findMany({
    where: { ...acceptedShare, sharedExpense: { transaction: { is: { ...where, type: "expense" } } } },
    select: {
      shareAmount: true,
      sharedExpense: { select: { transaction: { select: { categoryId: true, executionCurrency: true } } } }
    }
  });

  const buckets = new Map<string, { categoryId: string | null; executionCurrency: string; amount: Prisma.Decimal }>();
  for (const share of shares) {
    const { categoryId, executionCurrency } = share.sharedExpense.transaction!;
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
