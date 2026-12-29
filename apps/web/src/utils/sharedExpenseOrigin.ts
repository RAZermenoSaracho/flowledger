import type { TransactionType } from "@flowledger/shared";
import { formatMoney } from "./currency";
import type { SharedExpense } from "../types/sharedExpenses.types";

/** Type, currency, group and category of a shared expense's original transaction; `deleted` once only the server snapshot remains. */
export type SharedExpenseOrigin = {
  type: TransactionType | null;
  currency: string | null;
  groupId: string | null;
  categoryId: string | null;
  deleted: boolean;
};

/**
 * Single read path for a shared expense's original transaction facts: the attached transaction, else the snapshot the
 * server keeps after the original was deleted. A missing currency is `null`, never a default.
 */
export function sharedExpenseOrigin(
  sharedExpense: Pick<
    SharedExpense,
    "transaction" | "originType" | "originCurrency" | "originGroupId" | "originCategoryId"
  >
): SharedExpenseOrigin {
  const { transaction } = sharedExpense;
  if (transaction) {
    return {
      type: transaction.type,
      currency: transaction.executionCurrency,
      groupId: transaction.groupId ?? null,
      categoryId: transaction.categoryId ?? null,
      deleted: false
    };
  }
  return {
    type: sharedExpense.originType ?? null,
    currency: sharedExpense.originCurrency ?? null,
    groupId: sharedExpense.originGroupId ?? null,
    categoryId: sharedExpense.originCategoryId ?? null,
    deleted: true
  };
}

/** The category type a participant files their share under: a refund's share is expense reimbursement, not income. */
export function shareCategoryType(sharedExpense: Parameters<typeof sharedExpenseOrigin>[0]) {
  if (sharedExpense.transaction?.expenseOffsetCategoryId) return "expense";
  return sharedExpenseOrigin(sharedExpense).type ?? "expense";
}

/** Formats a shared expense's total in its origin currency; a bare amount when no currency is known, never a guessed one. */
export function formatSharedExpenseTotal(sharedExpense: Parameters<typeof sharedExpenseOrigin>[0] & { totalAmount: string }) {
  const { currency } = sharedExpenseOrigin(sharedExpense);
  return currency ? formatMoney(sharedExpense.totalAmount, currency) : sharedExpense.totalAmount;
}
