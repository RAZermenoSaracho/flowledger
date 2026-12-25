import { prisma } from "../../../db/prisma.js";
import { HttpError, notFound } from "../../../utils/httpError.js";
import {
  importedTransactionInclude,
  importedTransactionType,
  importValidationError,
  resolveImportedTransactionSelectionIds
} from "../utils/importedTransactionQuery.js";
import { assertImportedTransactionCategory, clearProviderPendingNotifications } from "./importedTransactionValidation.service.js";
import type { ImportedTransactionSelection } from "../types/transactions.types.js";

/** Updates the category on a pending imported transaction; throws if it's not still pending. */
export async function updateImportedTransactionCategory(
  userId: string,
  id: string,
  body: { categoryId?: string | null }
) {
  const existing = await prisma.providerImportedTransaction.findFirst({
    where: { id, userId },
    include: importedTransactionInclude
  });

  if (!existing) throw notFound("Imported transaction");
  if (existing.status !== "pending") {
    throw new HttpError(
      400,
      "Only pending imported transactions can be updated"
    );
  }

  const type = importedTransactionType(existing.amount);
  await assertImportedTransactionCategory({
    userId,
    categoryId: body.categoryId,
    type,
    unchanged: body.categoryId === existing.categoryId
  });

  return prisma.providerImportedTransaction.update({
    where: { id: existing.id },
    data: { categoryId: body.categoryId },
    include: importedTransactionInclude
  });
}

/** Marks a pending imported transaction as ignored; throws if it isn't currently pending. */
export async function ignoreImportedTransaction(userId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.providerImportedTransaction.updateMany({
      where: {
        id,
        userId,
        status: "pending"
      },
      data: { status: "ignored", errorMessage: null }
    });

    if (updated.count === 0) {
      const existing = await tx.providerImportedTransaction.findFirst({
        where: { id, userId }
      });
      if (!existing) throw notFound("Imported transaction");
      throw new HttpError(
        400,
        "Only pending imported transactions can be ignored"
      );
    }

    await clearProviderPendingNotifications(tx, userId);

    return tx.providerImportedTransaction.findUniqueOrThrow({
      where: { id },
      include: importedTransactionInclude
    });
  });
}

/** Reverts an ignored imported transaction back to pending; throws if it isn't currently ignored. */
export async function unignoreImportedTransaction(userId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.providerImportedTransaction.updateMany({
      where: {
        id,
        userId,
        status: "ignored"
      },
      data: { status: "pending" }
    });

    if (updated.count === 0) {
      const existing = await tx.providerImportedTransaction.findFirst({
        where: { id, userId }
      });
      if (!existing) throw notFound("Imported transaction");
      throw new HttpError(
        400,
        "Only ignored imported transactions can be unignored"
      );
    }

    return tx.providerImportedTransaction.findUniqueOrThrow({
      where: { id },
      include: importedTransactionInclude
    });
  });
}

/** Ignores a selection/batch of imported transactions; throws with all per-row errors if any selected row isn't pending. */
export async function batchIgnoreImportedTransactions(
  userId: string,
  selection: ImportedTransactionSelection
) {
  const ids = await resolveImportedTransactionSelectionIds(userId, selection);

  return prisma.$transaction(async (tx) => {
    const rows = await tx.providerImportedTransaction.findMany({
      where: { userId, id: { in: ids } },
      select: { id: true, status: true }
    });
    const errors = rows
      .filter((row) => row.status !== "pending")
      .map((row) =>
        importValidationError(
          row.id,
          "Only pending imported transactions can be ignored"
        )
      );

    if (errors.length > 0) {
      throw new HttpError(400, "Some imported transactions cannot be ignored", {
        errors
      });
    }

    const updated = await tx.providerImportedTransaction.updateMany({
      where: {
        id: { in: rows.map((row) => row.id) },
        userId,
        status: "pending"
      },
      data: { status: "ignored", errorMessage: null }
    });

    await clearProviderPendingNotifications(tx, userId);

    return updated.count;
  });
}

/** Un-ignores a selection/batch of imported transactions; throws with all per-row errors if any selected row isn't ignored. */
export async function batchUnignoreImportedTransactions(
  userId: string,
  selection: ImportedTransactionSelection
) {
  const ids = await resolveImportedTransactionSelectionIds(userId, selection);

  return prisma.$transaction(async (tx) => {
    const rows = await tx.providerImportedTransaction.findMany({
      where: { userId, id: { in: ids } },
      select: { id: true, status: true }
    });
    const errors = rows
      .filter((row) => row.status !== "ignored")
      .map((row) =>
        importValidationError(
          row.id,
          "Only ignored imported transactions can be unignored"
        )
      );

    if (errors.length > 0) {
      throw new HttpError(
        400,
        "Some imported transactions cannot be unignored",
        {
          errors
        }
      );
    }

    const updated = await tx.providerImportedTransaction.updateMany({
      where: {
        id: { in: rows.map((row) => row.id) },
        userId,
        status: "ignored"
      },
      data: { status: "pending" }
    });

    return updated.count;
  });
}
