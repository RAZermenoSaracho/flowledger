import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { createDisplayConverter } from "../../currencies/utils/displayConverter.js";
import { balanceDebt, participantStatus, remainingToSettle } from "../utils/debtCalculations.js";
import { debtInclude, publicTransactionSelect } from "../utils/debtInclude.js";
import { isDebtRelevantToUser, settlementSign } from "../utils/debtDirection.js";
import { isCountedShare } from "../utils/shareAcceptance.js";
import { withDebtSettlementDeletionFlags, withSettlementDeletionFlags } from "../utils/settlementDeletion.js";
import { projectDebtForViewer } from "../utils/settlementPrivacy.js";
import { collectSettlementIds, withReversals } from "../utils/reversalAttach.js";
import { projectReversalForViewer, reversalInclude } from "../utils/reversalPrivacy.js";
import { visibleToWhere } from "../utils/settlementVisibility.js";
import { buildPersonBalances } from "../utils/personBalances.js";
import { publicUserSelect, publicizeUsers, toPublicUser } from "../../users/utils/publicUser.js";
import { HttpError } from "../../../utils/httpError.js";
import type { SettlementApprovalChoices, SettlementBlocker } from "../types/debts.types.js";
import { SettlementPlanError } from "../utils/settlementPlanError.js";
import { loadApprovableSettlementRequest, planSettlementApproval } from "./settlementPlan.service.js";

async function withPreferredCurrencyOutstandingAmounts<
  TDebt extends { currency: string; outstandingAmount: Prisma.Decimal }
>(debts: TDebt[], preferredCurrency: string | null) {
  const converter = preferredCurrency ? createDisplayConverter(preferredCurrency) : null;
  return Promise.all(
    debts.map(async (debt) => {
      const { value, status, asOf } = converter
        ? await converter.convert(debt.outstandingAmount, debt.currency)
        : { value: debt.outstandingAmount, status: undefined, asOf: undefined };
      return {
        ...debt,
        outstandingAmountInPreferredCurrency: value?.toNumber() ?? null,
        ...(status ? { rateStatus: status } : {}),
        ...(asOf ? { rateAsOf: asOf } : {})
      };
    })
  );
}

/** Adds the viewer's earlier category choice to their own invitations (a raised share is asked again). */
async function withOwnCategory<T extends { id: string; userId: string | null }>(userId: string, debts: T[]) {
  const ids = debts.filter((debt) => debt.userId === userId).map((debt) => debt.id);
  if (ids.length === 0) return debts;
  const rows = await prisma.sharedExpenseParticipant.findMany({ where: { id: { in: ids }, userId }, select: { id: true, categoryId: true } });
  const chosen = new Map(rows.map((row) => [row.id, row.categoryId]));
  return debts.map((debt) => (chosen.has(debt.id) ? { ...debt, categoryId: chosen.get(debt.id) } : debt));
}

/**
 * Lists the user's debts split into owed-to-me/i-owe/settled (accepted shares only), plus `awaitingAcceptance`
 * (proposed, both sides), `rejectedShares` (owner only), and pending and approved settlement requests, with
 * outstanding amounts converted to their preferred currency. Every row carries `acceptance`; `groupId` is nulled
 * for shared expenses of Groups the viewer is not in. `reversedSettlementDebts` lists outstanding debts on which the
 * viewer can still see a reversed settlement (not hidden by them); `settledDebts` cannot show these because a reversal
 * makes the debt outstanding again.
 */
export async function listDebts(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { preferredCurrency: true }
  });
  const debts = publicizeUsers((await prisma.sharedExpenseParticipant.findMany({
    where: {
      OR: [{ userId }, { sharedExpense: { ownerUserId: userId } }]
    },
    include: debtInclude,
    orderBy: { createdAt: "desc" }
  })).map(withDebtSettlementDeletionFlags));
  const pendingSettlementRequests = publicizeUsers((await prisma.settlementRequest.findMany({
    where: {
      status: "pending",
      OR: [{ debtorUserId: userId }, { creditorUserId: userId }]
    },
    include: {
      debtor: { select: publicUserSelect },
      creditor: { select: publicUserSelect },
      sharedExpenseParticipant: {
        include: {
          sharedExpense: {
            include: {
              owner: { select: publicUserSelect },
              transaction: { select: publicTransactionSelect }
            }
          },
          user: { select: publicUserSelect }
        }
      }
    },
    orderBy: { createdAt: "desc" }
  })).map(withSettlementDeletionFlags));
  const approvedSettlementRequests = publicizeUsers((await prisma.settlementRequest.findMany({
    where: {
      status: { in: ["approved", "reversed"] },
      debtorUserId: userId,
      ...visibleToWhere(userId)
    },
    include: {
      debtor: { select: publicUserSelect },
      creditor: { select: publicUserSelect },
      sharedExpenseParticipant: {
        include: debtInclude
      }
    },
    orderBy: { approvedAt: "desc" }
  })).map((request) => ({
    ...withSettlementDeletionFlags(request),
    sharedExpenseParticipant: withDebtSettlementDeletionFlags(request.sharedExpenseParticipant)
  })));

  const withBalances = await withPreferredCurrencyOutstandingAmounts(
    debts
      .filter((debt) => isDebtRelevantToUser(debt, userId))
      .map((debt) => balanceDebt(debt)),
    user.preferredCurrency
  );

  const approvedSettlementRequestDebts =
    await withPreferredCurrencyOutstandingAmounts(
      approvedSettlementRequests.map((request) =>
        balanceDebt(request.sharedExpenseParticipant)
      ),
      user.preferredCurrency
    );

  const counted = withBalances.filter(isCountedShare);
  const iOwe = counted.filter(
    (debt) => debt.debtorUserId === userId && debt.outstandingAmount.gt(0)
  );
  const owedToMe = counted.filter(
    (debt) => debt.creditorUserId === userId && debt.outstandingAmount.gt(0)
  );

  const payload = {
    iOwe,
    owedToMe,
    awaitingAcceptance: await withOwnCategory(userId, withBalances.filter((debt) => debt.acceptance === "proposed")),
    rejectedShares: withBalances.filter(
      (debt) => debt.acceptance === "rejected" && debt.sharedExpense.ownerUserId === userId
    ),
    balances: buildPersonBalances(userId, owedToMe, iOwe),
    pendingSettlementRequests,
    approvedSettlementRequests: approvedSettlementRequests.map(
      (request, index) => ({
        ...request,
        sharedExpenseParticipant: approvedSettlementRequestDebts[index]
      })
    ),
    settledDebts: counted.filter((debt) => debt.outstandingAmount.isZero())
  };

  const ids = collectSettlementIds(payload);
  const [attempts, openAttempts] = await Promise.all([
    prisma.settlementReversal.findMany({
      where: {
        settlementRequestId: { in: [...ids] },
        OR: [{ requestedByUserId: userId }, { counterpartyUserId: userId }]
      },
      include: reversalInclude,
      orderBy: { createdAt: "desc" }
    }),
    prisma.settlementReversal.findMany({
      where: {
        status: "requested",
        OR: [{ requestedByUserId: userId }, { counterpartyUserId: userId }]
      },
      include: reversalInclude,
      orderBy: { createdAt: "desc" }
    })
  ]);
  const bySettlementId = new Map<string, unknown[]>();
  for (const attempt of attempts) {
    const list = bySettlementId.get(attempt.settlementRequestId!) ?? [];
    list.push(projectReversalForViewer(attempt, userId));
    bySettlementId.set(attempt.settlementRequestId!, list);
  }

  const projected = await projectDebtForViewer(
    { ...withReversals(payload, bySettlementId), reversalRequests: openAttempts.map((attempt) => projectReversalForViewer(attempt, userId)) },
    userId
  );
  const reversedSettlementDebts = [...projected.iOwe, ...projected.owedToMe].filter((debt) =>
    debt.settlementRequests?.some((request) => request.status === "reversed")
  );
  return { ...projected, reversedSettlementDebts };
}

/**
 * Read-only preview of what approving a pending settlement request would create, for its creditor (anyone else gets 404, an already approved request 409).
 * `own` is the creditor's income transaction in full; `counterparty` is the debtor's expense reduced to role, amount and currency, so
 * the debtor's account, category and applied amount never reach the creditor. `blockers` lists why approval would fail right now
 * (empty means it would succeed) and `own` is null while any exist. Uses the same plan as `approveSettlement`; nothing is written.
 */
export async function getSettlementApprovalPreview(
  userId: string,
  settlementRequestId: string,
  choices: SettlementApprovalChoices
) {
  const request = await loadApprovableSettlementRequest(prisma, userId, settlementRequestId);
  const debt = request.sharedExpenseParticipant;
  const sign = settlementSign(debt, request);
  const outstandingBefore = remainingToSettle(debt, sign);
  const paidAfter = debt.paidAmount.plus(request.amount.times(sign));
  const base = {
    settlementRequestId: request.id,
    amount: request.amount,
    currency: debt.currency,
    counterparty: {
      role: "debtor" as const,
      user: toPublicUser(request.debtor),
      type: "expense" as const,
      amount: request.amount,
      currency: debt.currency,
      dateRule: "at_approval" as const
    },
    debt: {
      outstandingBefore,
      outstandingAfter: remainingToSettle({ shareAmount: debt.shareAmount, paidAmount: paidAfter }, sign),
      statusAfter: participantStatus(debt.shareAmount, paidAfter)
    }
  };

  const blocked = (blocker: SettlementBlocker) => ({ ...base, own: null, blockers: [blocker] });
  try {
    const plan = await planSettlementApproval(prisma, userId, settlementRequestId, choices);
    const categoryIds = [plan.categoryId];
    const categories = await prisma.category.findMany({
      where: { id: { in: categoryIds } },
      select: { id: true, name: true }
    });
    const categoryRef = (id: string | null) => {
      const category = categories.find((item) => item.id === id);
      return category ? { id: category.id, name: category.name } : null;
    };
    return {
      ...base,
      own: {
        type: "income" as const,
        name: plan.transactionName,
        amount: request.amount,
        currency: debt.currency,
        dateRule: "at_approval" as const,
        account: { id: plan.creditorAccount.id, name: plan.creditorAccount.name, currency: plan.creditorAccount.currency },
        accountAmount: plan.creditorApplied.accountAmount,
        category: categoryRef(plan.categoryId),
        notes: plan.notes || null
      },
      blockers: [] as SettlementBlocker[]
    };
  } catch (error) {
    if (error instanceof SettlementPlanError) return blocked({ side: error.side, message: error.message });
    if (error instanceof HttpError && error.statusCode === 400) return blocked({ side: "you", message: error.message });
    throw error;
  }
}
