import type { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { HttpError } from "../../../utils/httpError.js";

/** Throws if `accountId` isn't an active account owned by `userId`; used to validate both sides of a settlement. */
export async function assertSettlementAccount(
  client: Prisma.TransactionClient | typeof prisma,
  userId: string,
  accountId: string
) {
  const account = await client.account.findFirst({
    where: { id: accountId, userId, isArchived: false }
  });
  if (!account) {
    throw new HttpError(400, "Account does not exist or is archived");
  }
  return account;
}

/** Throws if `categoryId` isn't an active category of the given `type`, visible to `userId` (personal or, if `groupId` is set, that group's). */
export async function assertSettlementCategory(
  client: Prisma.TransactionClient | typeof prisma,
  userId: string,
  categoryId: string,
  type: "income" | "expense",
  groupId?: string | null
) {
  if (groupId) {
    const category = await client.category.findFirst({
      where: {
        id: categoryId,
        type,
        groupId,
        isArchived: false,
        users: { some: { userId } }
      }
    });
    if (!category) {
      throw new HttpError(400, "Category does not exist or is archived");
    }
    return;
  }

  const category = await client.category.findFirst({
    where: {
      id: categoryId,
      type,
      groupId: null,
      isArchived: false,
      users: { some: { userId } }
    }
  });
  if (!category) {
    throw new HttpError(400, "Category does not exist or is archived");
  }
}
