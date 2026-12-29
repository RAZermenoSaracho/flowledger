import { exceedsCurrencyPrecision, type UpdateCategoryInput } from "@flowledger/shared";
import { prisma } from "../../../db/prisma.js";
import { badRequest } from "../../../utils/httpError.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { getEditableCategory } from "./read.service.js";

/** Sets or clears a group category's shared limit, in the group currency read in the same Serializable transaction. */
function updateGroupBudget(categoryId: string, data: Omit<UpdateCategoryInput, "monthlyBudget">, monthlyBudget: string | null) {
  return runSerializable(
    async (tx) => {
      const category = await tx.category.findUniqueOrThrow({
        where: { id: categoryId },
        select: { type: true, isArchived: true, group: { select: { currency: true, isArchived: true } } }
      });
      if (category.isArchived || category.group!.isArchived || (data.type ?? category.type) !== "expense") {
        throw badRequest("A monthly budget can only be set on an active expense category of an active group");
      }

      if (monthlyBudget === null) {
        await tx.groupCategoryBudget.deleteMany({ where: { categoryId } });
      } else {
        const currency = category.group!.currency;
        if (!currency) throw badRequest("Set the group currency on the group's General tab before adding a budget");
        if (exceedsCurrencyPrecision(monthlyBudget, currency)) {
          throw badRequest(`The budget has more decimal places than ${currency} allows`);
        }
        await tx.groupCategoryBudget.upsert({
          where: { categoryId },
          create: { categoryId, amount: monthlyBudget, currency },
          update: { amount: monthlyBudget, currency }
        });
      }

      return tx.category.update({ where: { id: categoryId }, data });
    },
    "The group changed while saving the budget; please retry",
    { retry: true }
  );
}

/**
 * Updates a category's name/type/color after confirming `userId` may edit it. `monthlyBudget`, when present, is the
 * caller's own limit on a personal category, or the shared limit of a group category (group admins only).
 */
export async function updateCategory(userId: string, categoryId: string, input: UpdateCategoryInput) {
  const { monthlyBudget, ...data } = input;
  const existing = await getEditableCategory(userId, categoryId);

  if (monthlyBudget === undefined) {
    return prisma.category.update({ where: { id: existing.id }, data });
  }

  if (existing.groupId) return updateGroupBudget(existing.id, data, monthlyBudget);

  if (existing.isArchived || (data.type ?? existing.type) !== "expense") {
    throw badRequest("A monthly budget can only be set on an active personal expense category");
  }

  let budget: { monthlyBudget: string | null; monthlyBudgetCurrency: string | null } = {
    monthlyBudget: null,
    monthlyBudgetCurrency: null
  };
  if (monthlyBudget !== null) {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { preferredCurrency: true } });
    const currency = (user.preferredCurrency || "USD").toUpperCase();
    if (exceedsCurrencyPrecision(monthlyBudget, currency)) {
      throw badRequest(`The budget has more decimal places than ${currency} allows`);
    }
    budget = { monthlyBudget, monthlyBudgetCurrency: currency };
  }

  return prisma.category.update({
    where: { id: existing.id },
    data: {
      ...data,
      users: { update: { where: { categoryId_userId: { categoryId: existing.id, userId } }, data: budget } }
    }
  });
}

/** Marks a category archived, recording `archivedAt`. */
export async function archiveCategory(userId: string, categoryId: string) {
  const existing = await getEditableCategory(userId, categoryId);

  return prisma.category.update({
    where: { id: existing.id },
    data: { isArchived: true, archivedAt: new Date() }
  });
}

/** Un-archives a category, clearing `archivedAt`. */
export async function restoreCategory(userId: string, categoryId: string) {
  const existing = await getEditableCategory(userId, categoryId);

  return prisma.category.update({
    where: { id: existing.id },
    data: { isArchived: false, archivedAt: null }
  });
}
