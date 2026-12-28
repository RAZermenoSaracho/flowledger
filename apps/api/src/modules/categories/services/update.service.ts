import { exceedsCurrencyPrecision, type UpdateCategoryInput } from "@flowledger/shared";
import { prisma } from "../../../db/prisma.js";
import { badRequest } from "../../../utils/httpError.js";
import { getEditableCategory } from "./read.service.js";

/** Updates a category's name/type/color after confirming `userId` may edit it, plus the caller's monthly budget when `monthlyBudget` is present. */
export async function updateCategory(userId: string, categoryId: string, input: UpdateCategoryInput) {
  const { monthlyBudget, ...data } = input;
  const existing = await getEditableCategory(userId, categoryId);

  if (monthlyBudget === undefined) {
    return prisma.category.update({ where: { id: existing.id }, data });
  }

  if (existing.groupId || existing.isArchived || (data.type ?? existing.type) !== "expense") {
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
