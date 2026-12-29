import { exceedsCurrencyPrecision, type UpdateCategoryInput } from "@flowledger/shared";
import { prisma } from "../../../db/prisma.js";
import { badRequest, conflict } from "../../../utils/httpError.js";
import { getGroupAdmin } from "../../groups/services/read.service.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { getEditableCategory } from "./read.service.js";

/** Refuses a limit written in a currency that is no longer the one it would be stored in. */
function assertSameCurrency(typed: string | undefined, current: string) {
  if (typed && typed !== current) {
    throw conflict(`The budget currency is now ${current}, not ${typed}. Check the amount and save it again`);
  }
}

/** Sets or clears a group category's shared limit, in the group currency read in the same Serializable transaction. */
function updateGroupBudget(
  userId: string,
  categoryId: string,
  groupId: string,
  data: Omit<UpdateCategoryInput, "monthlyBudget" | "monthlyBudgetCurrency">,
  monthlyBudget: string | null,
  typedCurrency?: string
) {
  return runSerializable(
    async (tx) => {
      await getGroupAdmin(userId, groupId, tx);
      const category = await tx.category.findFirstOrThrow({
        where: { id: categoryId, group: { members: { some: { userId, role: "admin" } } } },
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
        if (!typedCurrency) throw badRequest("Send monthlyBudgetCurrency, the group currency the limit is written in");
        assertSameCurrency(typedCurrency, currency);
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
  const { monthlyBudget, monthlyBudgetCurrency, ...data } = input;
  const existing = await getEditableCategory(userId, categoryId);

  if (monthlyBudget === undefined) {
    return prisma.category.update({ where: { id: existing.id }, data });
  }

  if (existing.groupId) {
    return updateGroupBudget(userId, existing.id, existing.groupId, data, monthlyBudget, monthlyBudgetCurrency);
  }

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
    assertSameCurrency(monthlyBudgetCurrency, currency);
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
