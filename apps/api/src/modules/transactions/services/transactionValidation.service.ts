import type { CreditCardKind } from "@flowledger/shared";
import { prisma } from "../../../db/prisma.js";
import { badRequest, HttpError } from "../../../utils/httpError.js";
import {
  assertCategory,
  getGroupMembership
} from "../../groups/services/read.service.js";

/** Throws if any of the given account/category relations don't belong to `userId` (or, for a group transaction, aren't valid group-scoped resources — see {@link assertGroupRelations}). */
export async function assertOwnedRelations(
  userId: string,
  input: {
    accountId?: string | null;
    transferToAccountId?: string | null;
    categoryId?: string | null;
    expenseOffsetCategoryId?: string | null;
    groupId?: string | null;
  }
) {
  if (input.accountId) {
    const account = await prisma.account.findFirst({
      where: { id: input.accountId, userId, isArchived: false }
    });
    if (!account)
      throw new HttpError(400, "Account does not exist or is archived");
  }

  if (input.transferToAccountId) {
    const account = await prisma.account.findFirst({
      where: { id: input.transferToAccountId, userId, isArchived: false }
    });
    if (!account) {
      throw new HttpError(
        400,
        "Destination account does not exist or is archived"
      );
    }
  }

  if (input.categoryId && !input.groupId) {
    const category = await prisma.category.findFirst({
      where: {
        id: input.categoryId,
        groupId: null,
        isArchived: false,
        users: { some: { userId } }
      }
    });
    if (!category)
      throw new HttpError(400, "Category does not exist or is archived");
  }

  if (input.expenseOffsetCategoryId && !input.groupId) {
    const category = await prisma.category.findFirst({
      where: {
        id: input.expenseOffsetCategoryId,
        type: "expense",
        groupId: null,
        isArchived: false,
        users: { some: { userId } }
      }
    });
    if (!category) {
      throw new HttpError(
        400,
        "Expense offset category does not exist or is archived"
      );
    }
  }
}

/** Throws if `groupId` (when set) isn't an active group the user belongs to, or its category/expense-offset-category relations aren't valid for that group. `groupUnchanged` skips only the archived check (membership is always enforced) so a transaction keeps its historical (possibly archived) group; `categoryUnchanged` and `expenseOffsetUnchanged` do the same for the stored category links. */
export async function assertGroupRelations(
  userId: string,
  input: {
    groupId?: string | null;
    categoryId?: string | null;
    expenseOffsetCategoryId?: string | null;
    groupUnchanged?: boolean;
    categoryUnchanged?: boolean;
    expenseOffsetUnchanged?: boolean;
  }
) {
  if (input.groupId) {
    await getGroupMembership(userId, input.groupId);
    if (!input.groupUnchanged) {
      const group = await prisma.group.findFirst({
        where: { id: input.groupId, isArchived: false }
      });
      if (!group) throw new HttpError(400, "Group does not exist or is archived");
    }
  }

  if (input.groupId) {
    await assertCategory(userId, input.groupId, input.categoryId, input.categoryUnchanged);

    if (input.expenseOffsetCategoryId) {
      const category = await prisma.category.findFirst({
        where: {
          id: input.expenseOffsetCategoryId,
          type: "expense",
          groupId: input.groupId,
          ...(input.expenseOffsetUnchanged ? {} : { isArchived: false }),
          users: { some: { userId } }
        }
      });
      if (!category) {
        throw new HttpError(
          400,
          "Expense offset category does not exist or is archived"
        );
      }
    }
  }
}

/** Throws if an expense-offset category is set on a non-income transaction. */
export function assertExpenseOffsetAllowed(input: {
  type?: "income" | "expense" | "transfer";
  expenseOffsetCategoryId?: string | null;
}) {
  if (input.expenseOffsetCategoryId && input.type !== "income") {
    throw new HttpError(400, "Expense offsets are only supported for income");
  }
}

/** Throws if a transfer is missing its from/to accounts, reuses the same account on both sides, carries category/group fields, or is marked as a shared expense. */
export function assertTransferAllowed(input: {
  type?: "income" | "expense" | "transfer";
  accountId?: string | null;
  transferToAccountId?: string | null;
  categoryId?: string | null;
  expenseOffsetCategoryId?: string | null;
  groupId?: string | null;
  sharedExpense?: unknown;
}) {
  if (input.type === "transfer") {
    if (!input.accountId) {
      throw new HttpError(400, "From account is required for transfers");
    }

    if (!input.transferToAccountId) {
      throw new HttpError(400, "To account is required for transfers");
    }

    if (input.accountId === input.transferToAccountId) {
      throw new HttpError(
        400,
        "Source and destination accounts must be different"
      );
    }

    if (input.categoryId || input.expenseOffsetCategoryId || input.groupId) {
      throw new HttpError(
        400,
        "Transfers cannot have category, expense offset, or group fields"
      );
    }

    if (input.sharedExpense) {
      throw new HttpError(400, "Transfers cannot be shared transactions");
    }
  }

  if (input.type !== "transfer" && input.transferToAccountId) {
    throw new HttpError(
      400,
      "Destination account is only supported for transfers"
    );
  }
}

/** Returns the currencies of the user's source and destination accounts (null where unset), for resolving applied amounts. */
export async function findAccountCurrencies(
  userId: string,
  accountId: string | null | undefined,
  transferToAccountId: string | null | undefined
) {
  const ids = [accountId, transferToAccountId].filter((id): id is string => !!id);
  const accounts = ids.length
    ? await prisma.account.findMany({
        where: { id: { in: ids }, userId },
        select: { id: true, currency: true }
      })
    : [];
  const currencyOf = (id: string | null | undefined) =>
    accounts.find((account) => account.id === id)?.currency ?? null;

  return {
    accountCurrency: currencyOf(accountId),
    destinationCurrency: currencyOf(transferToAccountId)
  };
}

function fieldError(field: string, message: string) {
  return badRequest(message, { issues: { formErrors: [], fieldErrors: { [field]: [message] } } });
}

/**
 * Resolves the `creditCardKind` a transaction may carry: `payment`/`refund`/`cashback` only on income into a `credit_card` account,
 * `interest` only on an expense on one, never on a transfer; `refund` also requires `expenseOffsetCategoryId`.
 *
 * With `lenient: false` a non-qualifying kind throws a 400 naming `creditCardKind` (or `expenseOffsetCategoryId` for a refund);
 * with `lenient: true` (a stored kind that may have stopped qualifying after an edit) it returns `null` so the caller clears it.
 * The account is only read when a kind is set. Returns the kind to persist.
 */
export async function resolveCreditCardKind(
  userId: string,
  input: {
    type?: "income" | "expense" | "transfer";
    accountId?: string | null;
    creditCardKind?: CreditCardKind | null;
    expenseOffsetCategoryId?: string | null;
  },
  { lenient }: { lenient: boolean }
): Promise<CreditCardKind | null> {
  const kind = input.creditCardKind ?? null;
  if (!kind) return null;

  const account = input.accountId
    ? await prisma.account.findFirst({
        where: { id: input.accountId, userId },
        select: { type: true }
      })
    : null;
  const expected = kind === "interest" ? "expense" : "income";
  if (account?.type !== "credit_card" || input.type !== expected) {
    if (lenient) return null;
    throw fieldError(
      "creditCardKind",
      kind === "interest"
        ? "creditCardKind interest is only allowed on an expense on a credit card account"
        : `creditCardKind ${kind} is only allowed on income on a credit card account`
    );
  }
  if (kind === "refund" && !input.expenseOffsetCategoryId) {
    if (lenient) return null;
    throw fieldError("expenseOffsetCategoryId", "A refund requires expenseOffsetCategoryId (the refunded category)");
  }
  return kind;
}
