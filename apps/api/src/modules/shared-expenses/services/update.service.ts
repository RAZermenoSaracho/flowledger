import type { Prisma } from "@prisma/client";
import type { UpdateSharedExpenseInput } from "@flowledger/shared";
import { SENDER_PLACEHOLDER } from "../../notifications/utils/senderPlaceholder.js";
import { prisma } from "../../../db/prisma.js";
import { HttpError, conflict, notFound } from "../../../utils/httpError.js";
import { createDedupedNotifications } from "../../notifications/services/create.service.js";
import { publicUserSelect, publicizeUsers } from "../../users/utils/publicUser.js";
import { SHARED_EXPENSE_RETRY_MESSAGE, sharedExpenseOrigin } from "../utils/sharedExpenseOrigin.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { fieldError } from "../utils/shareGuards.js";
import { legacyParticipantsToSharing } from "../utils/sharingInput.js";
import { applySharedExpenseToTransaction, sharedExpenseResponseInclude } from "./apply.service.js";
import { getSharedExpenseById } from "./read.service.js";

const RECORD_DELETED = "The original transaction was deleted; this shared expense can no longer be edited.";

/**
 * Updates a shared expense owned by `userId` through {@link applySharedExpenseToTransaction}: participants are diffed
 * (never deleted and recreated), client `paidAmount`/`status` are ignored and every settlement guard applies. The
 * shared expense cannot be moved to another transaction. Once the original transaction was deleted, only `title` and
 * `status` can change; any other edit is a 409. Guard and write run in one Serializable transaction (a lost race is a 409).
 */
export async function updateSharedExpense(userId: string, sharedExpenseId: string, input: UpdateSharedExpenseInput) {
  const existing = await prisma.sharedExpense.findFirst({
    where: { id: sharedExpenseId, ownerUserId: userId },
    include: { transaction: true }
  });
  if (!existing) throw notFound("Shared expense");
  if (input.transactionId && input.transactionId !== existing.transactionId) {
    throw fieldError("transactionId", "A shared expense cannot be moved to another transaction");
  }

  const { transaction } = existing;
  if (!transaction) {
    if (input.participants) {
      throw conflict(RECORD_DELETED);
    }
    return publicizeUsers(
      await prisma.sharedExpense.update({
        where: { id: existing.id },
        data: { title: input.title, status: input.status },
        include: sharedExpenseResponseInclude
      })
    );
  }

  return runSerializable(async (tx) => {
    // Read again under the lock: a currency change since the read above must not be undone.
    const current = await tx.sharedExpense.findFirst({
      where: { id: existing.id, ownerUserId: userId },
      include: { transaction: true }
    });
    if (!current) throw notFound("Shared expense");
    if (!current.transaction) throw conflict(RECORD_DELETED);
    const updated = await applySharedExpenseToTransaction(tx, userId, current.transaction, current.transaction.type, {
      enabled: true,
      title: input.title,
      participants: input.participants ? legacyParticipantsToSharing(input.participants) : undefined
    }, input.confirm);
    if (input.status && input.status !== current.status) {
      return publicizeUsers(
        await tx.sharedExpense.update({
          where: { id: existing.id },
          data: { status: input.status },
          include: sharedExpenseResponseInclude
        })
      );
    }
    return updated!;
  }, SHARED_EXPENSE_RETRY_MESSAGE);
}

/**
 * Refuses a category the participant cannot file the share under: it must be active, of the shared record's type, and
 * either personal or of an active Group they belong to (any of theirs, not only the record's).
 */
async function assertShareCategory(tx: Prisma.TransactionClient, userId: string, sharedExpenseId: string, categoryId: string) {
  const sharedExpense = await tx.sharedExpense.findUniqueOrThrow({
    where: { id: sharedExpenseId },
    include: { transaction: true }
  });
  const category = await tx.category.findFirst({
    where: {
      id: categoryId,
      // A refund's share is expense reimbursement, so it takes an expense category like any expense share.
      type:
        sharedExpenseOrigin(sharedExpense).type === "income" && !sharedExpense.transaction?.expenseOffsetCategoryId
          ? "income"
          : "expense",
      isArchived: false,
      users: { some: { userId } },
      OR: [{ groupId: null }, { group: { isArchived: false, members: { some: { userId } } } }]
    },
    select: { id: true }
  });
  if (!category) throw fieldError("categoryId", "Category does not exist or is archived");
}

/**
 * The participant `userId` accepts or rejects their own `proposed` allocations of a shared expense. With
 * `participantId` only that allocation is answered (it must be the caller's, else 404; not `proposed`, else 400);
 * without it every `proposed` allocation of the caller on that expense is answered (none, 400). Scoped by
 * `sharedExpenseId` and `userId`, so the owner and other users get 404. Notifies the owner once per allocation.
 * `categoryId` files the accepted share under the caller's own category (see {@link assertShareCategory}); null clears it;
 * omitted, an earlier choice is kept (none, uncategorized). On a share already accepted, sending it (null to clear) changes only the category.
 * @returns the shared expense as the participant sees it.
 */
export async function respondToSharedExpense(
  userId: string,
  sharedExpenseId: string,
  decision: "accepted" | "rejected",
  participantId?: string,
  categoryId?: string | null
) {
  await prisma.$transaction(async (tx) => {
    const rows = await tx.sharedExpenseParticipant.findMany({
      where: { sharedExpenseId, userId, ...(participantId ? { id: participantId } : {}) },
      include: {
        sharedExpense: { select: { ownerUserId: true, title: true, transactionId: true } },
        user: { select: publicUserSelect }
      },
      orderBy: { createdAt: "asc" }
    });
    if (rows.length === 0) throw notFound("Shared expense");
    let targets = participantId ? rows : rows.filter((row) => row.acceptance === "proposed");
    if (categoryId) await assertShareCategory(tx, userId, sharedExpenseId, categoryId);

    const refiles = decision === "accepted" && categoryId !== undefined && !targets.some((row) => row.acceptance === "proposed");
    const accepted = rows.filter((row) => row.acceptance === "accepted");
    if (refiles && accepted.length > 0) {
      await tx.sharedExpenseParticipant.updateMany({
        where: { id: { in: accepted.map((row) => row.id) }, userId, acceptance: "accepted" },
        data: { categoryId }
      });
      targets = [];
    } else if (targets.length === 0) {
      throw new HttpError(400, `This share is already ${rows[0]!.acceptance}`);
    }

    for (const row of targets) {
      const changed = await tx.sharedExpenseParticipant.updateMany({
        where: { id: row.id, userId, acceptance: "proposed" },
        data: { acceptance: decision, ...(decision === "accepted" && categoryId !== undefined ? { categoryId } : {}) }
      });
      if (changed.count === 0) throw new HttpError(400, `This share is already ${row.acceptance}`);
    }

    if (targets.length === 0) return;
    await createDedupedNotifications(
      tx,
      targets.map((row) => ({
        userId: row.sharedExpense.ownerUserId,
        senderUserId: userId,
        type: decision === "accepted" ? ("shared_expense_accepted" as const) : ("shared_expense_rejected" as const),
        title: decision === "accepted" ? "Share accepted" : "Share rejected",
        message: `${SENDER_PLACEHOLDER} ${decision === "accepted" ? "accepted" : "rejected"} their share of ${row.sharedExpense.title}.`,
        metadata: { sharedExpenseId, transactionId: row.sharedExpense.transactionId, participantId: row.id }
      }))
    );
  });

  return getSharedExpenseById(userId, sharedExpenseId);
}
