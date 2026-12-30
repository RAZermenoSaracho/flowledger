import type { Prisma } from "@prisma/client";
import type { SharedExpenseOrigin, SharedExpenseOriginInput } from "../types/sharedExpenses.types.js";

/**
 * Single read path for a shared expense's original transaction facts. Reads the attached transaction when present,
 * otherwise the snapshot written when the transaction was deleted. Never returns a default currency: a missing value is `null`.
 */
export function sharedExpenseOrigin(sharedExpense: SharedExpenseOriginInput): SharedExpenseOrigin {
  const { transaction } = sharedExpense;
  if (transaction) {
    return {
      type: transaction.type,
      currency: transaction.executionCurrency ?? null,
      groupId: transaction.groupId ?? null,
      categoryId: transaction.categoryId ?? null,
      date: transaction.date ?? null,
      deleted: false,
      deletedAt: null
    };
  }
  return {
    type: sharedExpense.originType ?? null,
    currency: sharedExpense.originCurrency ?? null,
    groupId: sharedExpense.originGroupId ?? null,
    categoryId: sharedExpense.originCategoryId ?? null,
    date: sharedExpense.originDate ?? null,
    deleted: true,
    deletedAt: sharedExpense.originTransactionDeletedAt ?? null
  };
}

/**
 * `where` for shared expenses owned by someone other than `ownerUserId` whose snapshot still references `groupId` or any
 * of `categoryIds`. Attached expenses are covered by the Transaction references; this finds the detached ones.
 */
export function detachedOriginReferenceWhere(input: {
  ownerUserId: string;
  groupId?: string;
  categoryIds?: string[];
}): Prisma.SharedExpenseWhereInput {
  const references: Prisma.SharedExpenseWhereInput[] = [];
  if (input.groupId) references.push({ originGroupId: input.groupId });
  if (input.categoryIds?.length) references.push({ originCategoryId: { in: input.categoryIds } });
  return { transactionId: null, ownerUserId: { not: input.ownerUserId }, OR: references };
}

/** 409 text when a share-affecting write loses a Serializable race with a concurrent accept, payment or delete. */
export const SHARED_EXPENSE_RETRY_MESSAGE = "The shared expense changed at the same time. Please retry";
