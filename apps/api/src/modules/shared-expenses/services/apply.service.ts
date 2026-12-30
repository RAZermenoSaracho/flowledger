import { Prisma } from "@prisma/client";
import { SENDER_PLACEHOLDER } from "../../notifications/utils/senderPlaceholder.js";
import { createDedupedNotifications } from "../../notifications/services/create.service.js";
import type { NotificationInput } from "../../notifications/types/notifications.types.js";
import { moneyText } from "../../notifications/utils/moneyText.js";
import { participantStatus } from "../../debts/utils/debtCalculations.js";
import { deleteSharedTransactionData } from "../../transactions/utils/sharedTransactionCleanup.js";
import { voidOpenReversals } from "../../debts/services/reversal.service.js";
import { publicUserSelect, publicizeUsers } from "../../users/utils/publicUser.js";
import { HttpError } from "../../../utils/httpError.js";
import type { SharingInput } from "../types/sharedExpenses.types.js";
import {
  assertAmountPrecision,
  assertShareableTransaction,
  validateSharedExpenseParticipants
} from "../utils/assertions.js";
import {
  assertCurrencyMovable,
  assertNotSettled,
  assertRemovable,
  assertShareEditable,
  assertTypeChangeAllowed,
  fieldError,
  hasSettlementActivity
} from "../utils/shareGuards.js";
import { normalizeSharedExpenseParticipants } from "./read.service.js";

/** The transaction columns the helper needs; `type` is the value after the surrounding update. */
type SharedTransaction = {
  id: string;
  name: string;
  amount: Prisma.Decimal;
  type: "income" | "expense" | "transfer";
  executionCurrency: string;
  accountId?: string | null;
};

type NormalizedParticipant = Awaited<ReturnType<typeof normalizeSharedExpenseParticipants>>[number];

/** Include for every shared expense this module returns: participants carry only the public user columns, so snapshots never show a real name. */
export const sharedExpenseResponseInclude = {
  transaction: true,
  participants: { include: { user: { select: publicUserSelect } } }
} as const;

/**
 * The one writer of sharing state for a transaction, run inside the caller's `$transaction`: enable/edit/disable
 * sharing, diffing participants by `id`/`userId` (manual ones by name) so payment fields survive, enforcing every
 * settlement guard (400 with `details.issues.fieldErrors`), applying the consent rules (new app users `proposed`,
 * manual always `accepted`, raised share or direction flip `accepted` -> `proposed`, changed rejected share ->
 * `proposed`) and sending de-duplicated notifications. Client payment fields never reach it.
 *
 * `previousType` is the transaction type before the surrounding update. `input` undefined means "no structural
 * change" (the transaction's type or amount changed): direction flips still re-propose, and a transfer removes sharing.
 * With `currencyChanged`, every restated row takes the new currency, an app user's is proposed (again) and notified, and
 * a row with a payment or a pending, approved or reversed settlement request cannot move (400 on `executionCurrency`).
 * @returns the shared expense with `transaction` and `participants`, or `null` when none remains.
 */
export async function applySharedExpenseToTransaction(
  tx: Prisma.TransactionClient,
  ownerUserId: string,
  transaction: SharedTransaction,
  previousType: SharedTransaction["type"],
  input?: SharingInput,
  currencyChanged = false
) {
  const existing = await tx.sharedExpense.findUnique({
    where: { transactionId: transaction.id },
    include: { participants: { include: { settlementRequests: true } } }
  });
  const directionFlip =
    Boolean(existing) && previousType !== "transfer" && transaction.type !== "transfer" && previousType !== transaction.type;
  if (existing) assertTypeChangeAllowed(existing.participants, previousType, transaction.type);

  if (transaction.type === "transfer") {
    if (input?.enabled) assertShareableTransaction(transaction);
    if (existing) await removeSharedExpense(tx, ownerUserId, existing);
    return null;
  }

  if (input?.enabled === false) {
    if (existing) await removeSharedExpense(tx, ownerUserId, existing);
    return null;
  }

  if (!existing && !input) return null;

  const requested = input?.enabled ? input.participants : undefined;
  const existingUserIds = new Set(
    (existing?.participants ?? []).flatMap((participant) => (participant.userId ? [participant.userId] : []))
  );
  const normalized = requested
    ? await normalizeSharedExpenseParticipants(ownerUserId, requested, { client: tx, existingUserIds })
    : undefined;
  normalized?.forEach((participant, index) =>
    assertAmountPrecision(participant.share, transaction.executionCurrency, `sharedExpense.participants.${index}.share`)
  );

  const title = (input?.enabled ? input.title : undefined) ?? existing?.title ?? transaction.name;
  const notifications: NotificationInput[] = [];
  const base = (sharedExpenseId: string, participantId: string) => ({
    sharedExpenseId,
    transactionId: transaction.id,
    participantId
  });

  if (!existing) {
    const participants = normalized ?? [];
    const newUserIds = participants.flatMap((participant) => (participant.userId ? [participant.userId] : []));
    if (new Set(newUserIds).size !== newUserIds.length) throw new HttpError(400, "A participant can only be added once");
    validateSharedExpenseParticipants(
      transaction.amount,
      participants.map((participant) => ({ shareAmount: participant.share }))
    );
    // Locks the record so sharing and marking it as a settlement cannot both succeed.
    const locked = await tx.transaction.updateMany({
      where: { id: transaction.id, isSettlement: false },
      data: { isSettlement: false }
    });
    if (locked.count === 0) throw fieldError("isSettlement", "A settlement payment cannot be shared");
    const created = await tx.sharedExpense.create({
      data: {
        transactionId: transaction.id,
        title,
        totalAmount: transaction.amount,
        ownerUserId,
        participants: {
          create: participants.map((participant) => ({
            userId: participant.userId ?? null,
            participantName: participant.participantName,
            shareAmount: new Prisma.Decimal(participant.share),
            currency: transaction.executionCurrency,
            acceptance: participant.userId ? ("proposed" as const) : ("accepted" as const)
          }))
        }
      },
      include: { participants: true }
    });
    for (const participant of created.participants) {
      if (!participant.userId) continue;
      notifications.push({
        userId: participant.userId,
        senderUserId: ownerUserId,
        type: "shared_expense_invited",
        title: "Shared expense invitation",
        message: `${SENDER_PLACEHOLDER} proposed ${moneyText(participant.shareAmount, transaction.executionCurrency)} of ${title} for you.`,
        metadata: base(created.id, participant.id)
      });
    }
    await createDedupedNotifications(tx, notifications);
    return publicizeUsers(
      await tx.sharedExpense.findUniqueOrThrow({ where: { id: created.id }, include: sharedExpenseResponseInclude })
    );
  }

  type Row = (typeof existing.participants)[number];
  const matchedIds = new Set<string>();
  const desired: { row: Row | null; input: NormalizedParticipant | null; share: Prisma.Decimal; index: number }[] = [];
  if (normalized) {
    const claim = (row: Row) => {
      if (matchedIds.has(row.id)) throw new HttpError(400, "A participant can only be added once");
      matchedIds.add(row.id);
    };
    const rowFor: (Row | null)[] = normalized.map((participant, index) => {
      if (!participant.id) return null;
      const byId = existing.participants.find((candidate) => candidate.id === participant.id);
      if (!byId) {
        throw fieldError(`sharedExpense.participants.${index}.id`, "Participant does not belong to this shared expense");
      }
      if ((participant.userId ?? null) !== byId.userId) {
        throw fieldError(`sharedExpense.participants.${index}.id`, "Participant id does not match the given user");
      }
      if (!participant.userId && participant.manualName && !byId.userId && byId.participantName !== participant.participantName) {
        assertNotSettled(byId, `sharedExpense.participants.${index}.id`);
      }
      claim(byId);
      return byId;
    });
    const newLinesPerUser = new Map<string, number>();
    normalized.forEach((participant, index) => {
      let row = rowFor[index] ?? null;
      if (!row && participant.userId) {
        const userRows = existing.participants.filter((candidate) => candidate.userId === participant.userId);
        if (userRows.length > 1 && !userRows.every((candidate) => matchedIds.has(candidate.id))) {
          throw fieldError(`sharedExpense.participants.${index}.id`, "participant id required");
        }
        if (userRows.length === 1 && !matchedIds.has(userRows[0]!.id)) row = userRows[0]!;
        else if (userRows.length > 0) {
          if (!userRows.every(hasSettlementActivity)) {
            throw fieldError(
              `sharedExpense.participants.${index}.share`,
              "Edit the existing allocation instead of adding another one for the same user."
            );
          }
        }
        const lines = (newLinesPerUser.get(participant.userId) ?? 0) + (row ? 0 : 1);
        newLinesPerUser.set(participant.userId, lines);
        if (lines > 1) throw new HttpError(400, "A participant can only be added once");
        if (row) claim(row);
      } else if (!row && !participant.userId) {
        row =
          existing.participants.find(
            (candidate) =>
              !candidate.userId && candidate.participantName === participant.participantName && !matchedIds.has(candidate.id)
          ) ?? null;
        if (row) claim(row);
      }
      desired.push({ row, input: participant, share: new Prisma.Decimal(participant.share), index });
    });
  } else {
    existing.participants.forEach((row, index) =>
      desired.push({ row, input: null, share: row.shareAmount, index })
    );
  }

  const removals = normalized ? existing.participants.filter((row) => !matchedIds.has(row.id)) : [];
  validateSharedExpenseParticipants(
    transaction.amount,
    desired.map((entry) => ({ shareAmount: entry.share }))
  );

  const updatedMessage = (verb: string) => `${SENDER_PLACEHOLDER} ${verb} ${title}.`;
  for (const entry of desired) {
    if (!entry.row) {
      const participant = entry.input!;
      const row = await tx.sharedExpenseParticipant.create({
        data: {
          sharedExpenseId: existing.id,
          userId: participant.userId ?? null,
          participantName: participant.participantName,
          shareAmount: new Prisma.Decimal(participant.share),
          currency: transaction.executionCurrency,
          acceptance: participant.userId ? "proposed" : "accepted"
        }
      });
      if (row.userId) {
        notifications.push({
          userId: row.userId,
          senderUserId: ownerUserId,
          type: "shared_expense_invited",
          title: "Shared expense invitation",
          message: `${SENDER_PLACEHOLDER} proposed ${moneyText(row.shareAmount, transaction.executionCurrency)} of ${title} for you.`,
          metadata: base(existing.id, row.id)
        });
      }
      continue;
    }

    const { row } = entry;
    const field = `sharedExpense.participants.${entry.index}.share`;
    if (currencyChanged) assertCurrencyMovable(row);
    assertShareEditable(row, entry.share, field);
    const amountChanged = !entry.share.eq(row.shareAmount);
    const raised = entry.share.gt(row.shareAmount);
    let acceptance = row.acceptance;
    if (row.userId) {
      if (row.acceptance === "accepted" && (raised || directionFlip || currencyChanged)) acceptance = "proposed";
      else if (row.acceptance === "rejected" && (amountChanged || currencyChanged)) acceptance = "proposed";
    }
    if (amountChanged || currencyChanged || acceptance !== row.acceptance) {
      const updated = await tx.sharedExpenseParticipant.updateMany({
        where: {
          id: row.id,
          paidAmount: row.paidAmount,
          acceptance: row.acceptance,
          ...(amountChanged || currencyChanged
            ? {
                settlementRequests: {
                  none: {
                    status: "pending",
                    id: { notIn: row.settlementRequests.filter((request) => request.status === "pending").map((request) => request.id) }
                  }
                }
              }
            : {})
        },
        data: {
          shareAmount: entry.share,
          status: participantStatus(entry.share, row.paidAmount),
          acceptance,
          ...(currencyChanged ? { currency: transaction.executionCurrency } : {})
        }
      });
      if (updated.count !== 1) throw changedWhileEditing();
    }
    // A new currency changes what an unanswered invitee would accept, so they hear it too.
    if (row.userId && acceptance === "proposed" && (row.acceptance !== "proposed" || currencyChanged)) {
      notifications.push({
        userId: row.userId,
        senderUserId: ownerUserId,
        type: "shared_expense_updated",
        title: "Shared expense updated",
        message: `${updatedMessage("changed the proposal for")} Your share is now ${moneyText(entry.share, transaction.executionCurrency)}; ${row.acceptance === "proposed" ? "accept or reject it" : "accept it again"}.`,
        metadata: base(existing.id, row.id)
      });
    }
  }

  removals.forEach((row, index) => assertRemovable(row, `sharedExpense.participants.removed.${index}`));
  if (removals.length > 0) {
    const remainingUserIds = new Set(
      desired.flatMap((entry) => {
        const userId = entry.row?.userId ?? entry.input?.userId;
        return userId ? [userId] : [];
      })
    );
    const removedUserIds = [
      ...new Set(removals.flatMap((row) => (row.userId && !remainingUserIds.has(row.userId) ? [row.userId] : [])))
    ];
    const retainedUserRemovals = removals.filter((row) => row.userId && remainingUserIds.has(row.userId));
    for (const row of removals) {
      const deleted = await tx.sharedExpenseParticipant.deleteMany({
        where: { id: row.id, paidAmount: row.paidAmount, settlementRequests: { none: { status: "pending" } } }
      });
      if (deleted.count !== 1) throw changedWhileEditing();
    }
    await tx.notification.deleteMany({
      where: { userId: { in: removedUserIds }, metadata: { path: ["sharedExpenseId"], equals: existing.id } }
    });
    for (const row of retainedUserRemovals) {
      await tx.notification.deleteMany({
        where: { userId: row.userId!, metadata: { path: ["participantId"], equals: row.id } }
      });
    }
    removedUserIds.forEach((userId) =>
      notifications.push({
        userId,
        senderUserId: ownerUserId,
        type: "shared_expense_updated",
        title: "Removed from shared expense",
        message: updatedMessage("removed you from"),
        metadata: { transactionId: transaction.id }
      })
    );
  }

  await tx.sharedExpense.update({
    where: { id: existing.id },
    data: { title, totalAmount: transaction.amount }
  });
  await createDedupedNotifications(tx, notifications);
  return publicizeUsers(
    await tx.sharedExpense.findUniqueOrThrow({ where: { id: existing.id }, include: sharedExpenseResponseInclude })
  );
}

function changedWhileEditing() {
  return new HttpError(409, "This shared expense changed while you were editing; please reload");
}

/**
 * Deletes `existing` with the owner's notifications about it and tells each participant it is no longer shared. With
 * `explicitDelete` the participants instead hear that the shared expense was deleted, with counts of what was removed
 * and no `sharedExpenseId`/`participantId`/`transactionId` metadata, so the notification opens `/debts` without a dead id.
 * No transaction of any user is changed either way.
 */
export async function removeSharedExpense(
  tx: Prisma.TransactionClient,
  ownerUserId: string,
  existing: {
    id: string;
    title: string;
    transactionId: string | null;
    participants: { id: string; userId: string | null; paidAmount?: Prisma.Decimal; settlementRequests: { id: string }[] }[];
  },
  options: { explicitDelete?: boolean } = {}
) {
  const recipients = existing.participants.flatMap((participant) => (participant.userId ? [participant.userId] : []));
  await voidOpenReversals(tx, existing.id);
  await deleteSharedTransactionData(tx, ownerUserId, existing);
  await createDedupedNotifications(
    tx,
    recipients.map((userId) => ({
      userId,
      senderUserId: ownerUserId,
      type: "shared_expense_updated" as const,
      title: options.explicitDelete ? "Shared expense deleted" : "Shared expense removed",
      message: options.explicitDelete ? deletedMessage(existing) : `${existing.title} is no longer shared.`,
      metadata: options.explicitDelete ? {} : { transactionId: existing.transactionId }
    }))
  );
}

function deletedMessage(existing: {
  title: string;
  participants: { paidAmount?: Prisma.Decimal; settlementRequests: { id: string }[] }[];
}) {
  const shares = existing.participants.length;
  const settlements = existing.participants.reduce((sum, participant) => sum + participant.settlementRequests.length, 0);
  const paid = existing.participants.filter((participant) => participant.paidAmount?.gt(0)).length;
  return `${existing.title} was deleted by its owner: ${shares} share(s), ${settlements} settlement record(s) and ${paid} recorded payment(s) were removed. Your transactions are unchanged.`;
}
