import { sharedExpenseOrigin } from "../../shared-expenses/utils/sharedExpenseOrigin.js";
import type { DebtDirection, DebtDirectionInput, DebtPositionInput } from "../types/debts.types.js";

/** Derives the debtor/creditor pair for a debt from its underlying transaction type. */
export function getDebtDirection(debt: DebtDirectionInput): DebtDirection | null {
  const participantUserId = debt.userId;
  const { type } = sharedExpenseOrigin(debt.sharedExpense);

  if (type === "expense") {
    return {
      debtorUserId: participantUserId,
      creditorUserId: debt.sharedExpense.ownerUserId
    };
  }

  if (type === "income") {
    return {
      debtorUserId: debt.sharedExpense.ownerUserId,
      creditorUserId: participantUserId
    };
  }

  return null;
}

/** Who owes whom now: the natural pair, swapped once more was paid than the share, because the excess is owed back. */
export function debtPosition(debt: DebtPositionInput): DebtDirection | null {
  const direction = getDebtDirection(debt);
  if (!direction || !debt.paidAmount.gt(debt.shareAmount)) return direction;
  return { debtorUserId: direction.creditorUserId, creditorUserId: direction.debtorUserId };
}

/** -1 when `request` returns money (its debtor is the debt's natural creditor) and so lowers `paidAmount`, else 1. */
export function settlementSign(debt: DebtDirectionInput, request: { debtorUserId: string }): 1 | -1 {
  return getDebtDirection(debt)?.creditorUserId === request.debtorUserId ? -1 : 1;
}

/**
 * Whether money is currently owed back to the debtor of `request`, so reversing that settlement alone would take from what
 * they are owed rather than only restore what they owe.
 */
export function isOwedBackToDebtor(debt: DebtPositionInput, request: { debtorUserId: string }) {
  return debt.paidAmount.minus(debt.shareAmount).times(settlementSign(debt, request)).gt(0);
}

/** Whether `userId` is the debtor or creditor on this debt. */
export function isDebtRelevantToUser(debt: DebtDirectionInput, userId: string) {
  const direction = getDebtDirection(debt);
  return direction?.debtorUserId === userId || direction?.creditorUserId === userId;
}

/** Whether `request` runs from the debtor to the creditor of `direction`. */
export function matchesDirection(direction: DebtDirection | null, request: { debtorUserId: string; creditorUserId: string }) {
  return direction?.debtorUserId === request.debtorUserId && direction.creditorUserId === request.creditorUserId;
}

/**
 * Whether a settlement request's parties still fit the debt: a payment in its natural direction, or a return while money is
 * owed back. Guards against approving after the underlying transaction changed.
 */
export function isSettlementDirectionCurrent(
  debt: DebtPositionInput,
  settlementRequest: { debtorUserId: string; creditorUserId: string }
) {
  return matchesDirection(getDebtDirection(debt), settlementRequest) || matchesDirection(debtPosition(debt), settlementRequest);
}
