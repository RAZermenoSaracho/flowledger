import type { TransactionType } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { SENDER_PLACEHOLDER } from "../../notifications/utils/senderPlaceholder.js";
import { createDedupedNotifications } from "../../notifications/services/create.service.js";
import type { NotificationInput } from "../../notifications/types/notifications.types.js";
import { moneyText } from "../../notifications/utils/moneyText.js";
import { participantStatus } from "../../debts/utils/debtCalculations.js";
import { deleteSharedTransactionData } from "../../transactions/utils/sharedTransactionCleanup.js";
import { voidOpenReversals } from "../../debts/services/reversal.service.js";
import { pendingRequestAmount } from "../utils/shareGuards.js";
import { publicUserSelect, publicizeUsers } from "../../users/utils/publicUser.js";
import { HttpError } from "../../../utils/httpError.js";
import type { GuardParticipant, SharingInput } from "../types/sharedExpenses.types.js";
import {
  assertAmountPrecision,
  assertShareableTransaction,
  validateSharedExpenseParticipants
} from "../utils/assertions.js";
import {
  acceptedCeiling,
  appendCorrection,
  assertConfirmed,
  consequenceOf,
  isCancelled,
  mustKeep
} from "../utils/corrections.js";
import { assertNoBlockedInvitees } from "../../users/services/read.service.js";
import {
  assertCurrencyMovable,
  assertNotSettled,
  assertShareEditable,
  assertTypeChangeAllowed,
  fieldError,
  hasMoneyRecorded,
  hasSettlementActivity
} from "../utils/shareGuards.js";
import { normalizeSharedExpenseParticipants } from "./read.service.js";

/** The transaction columns the helper needs; `type` is the value after the surrounding update. */
type SharedTransaction = {
  id: string;
  name: string;
  amount: Prisma.Decimal;
  type: TransactionType;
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
 * Accepted or paid shares are never deleted: removing one lowers it to what an income-origin share already paid
 * (0 for an expense) and keeps the row, its payments and its history. A change that reduces what another person owes
 * or is owed answers 409 `confirmation_required` until `confirm` carries its hash.
 *
 * `previousType` is the transaction type before the surrounding update. `input` undefined means "no structural
 * change" (the transaction's type or amount changed): direction flips still re-propose, and a transfer removes sharing.
 * A row with a share takes the record's currency: after a currency change an app user's is proposed (again) and notified,
 * and a row with money recorded cannot move (400 on `executionCurrency`). Cancelled rows keep their currency; one with
 * money in an old currency is left as it is and naming its user again adds a new line.
 * @returns the shared expense with `transaction` and `participants`, or `null` when none remains.
 */
export async function applySharedExpenseToTransaction(
  tx: Prisma.TransactionClient,
  ownerUserId: string,
  transaction: SharedTransaction,
  previousType: SharedTransaction["type"],
  input?: SharingInput,
  confirm?: string
) {
  const existing = await tx.sharedExpense.findUnique({
    where: { transactionId: transaction.id },
    include: { participants: { include: { settlementRequests: true } } }
  });
  const directionFlip =
    Boolean(existing) && previousType !== "transfer" && transaction.type !== "transfer" && previousType !== transaction.type;
  if (existing) assertTypeChangeAllowed(existing.participants, previousType, transaction.type);

  if (transaction.type !== "income" && transaction.type !== "expense") {
    if (input?.enabled) assertShareableTransaction(transaction);
    if (existing) await removeSharedExpense(tx, ownerUserId, existing, { confirm, type: previousType });
    return null;
  }

  if (input?.enabled === false) {
    if (existing) await removeSharedExpense(tx, ownerUserId, existing, { confirm, type: previousType });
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
  const stranded = (row: Row) => isCancelled(row) && row.currency !== transaction.executionCurrency && hasMoneyRecorded(row);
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
        const allRows = existing.participants.filter((candidate) => candidate.userId === participant.userId && !stranded(candidate));
        const liveRows = allRows.filter((candidate) => !isCancelled(candidate));
        const userRows = liveRows.length > 0 ? liveRows : allRows.slice(0, 1);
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
              !candidate.userId &&
              candidate.participantName === participant.participantName &&
              !matchedIds.has(candidate.id) &&
              !stranded(candidate)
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

  const unmatched = normalized ? existing.participants.filter((row) => !matchedIds.has(row.id) && !isCancelled(row)) : [];
  unmatched.filter(mustKeep).forEach((row) => desired.push({ row, input: null, share: lowestShare(row, transaction.type), index: -1 }));
  const removals = unmatched.filter((row) => !mustKeep(row));
  validateSharedExpenseParticipants(
    transaction.amount,
    desired.map((entry) => ({ shareAmount: entry.share }))
  );
  const movesCurrency = (entry: (typeof desired)[number]) =>
    Boolean(entry.row) && !entry.share.isZero() && entry.row!.currency !== transaction.executionCurrency;
  // Owing more is like a new invitation, whatever the share was before: a block in either direction refuses it.
  await assertNoBlockedInvitees(
    ownerUserId,
    desired.flatMap((entry) => {
      const userId = entry.row ? entry.row.userId : entry.input?.userId;
      return userId && (!entry.row || entry.share.gt(entry.row.shareAmount) || movesCurrency(entry)) ? [userId] : [];
    }),
    tx
  );
  // Everything that would refuse the change is checked before asking to confirm it.
  const paidOf = (entry: (typeof desired)[number]) =>
    !entry.row!.userId && entry.input?.paidAmount !== undefined ? new Prisma.Decimal(entry.input.paidAmount) : entry.row!.paidAmount;
  for (const entry of desired) {
    if (!entry.row) continue;
    const field = `sharedExpense.participants.${entry.index}`;
    if (movesCurrency(entry)) assertCurrencyMovable(entry.row);
    const paidAmount = paidOf(entry);
    const currency = movesCurrency(entry) ? transaction.executionCurrency : entry.row.currency;
    if (!paidAmount.eq(entry.row.paidAmount)) assertAmountPrecision(paidAmount, currency, `${field}.paidAmount`);
    // A moved row has no money in its old currency: its new share is compared only with what is paid in the new one.
    const shareAmount = movesCurrency(entry) ? Prisma.Decimal.max(entry.share, paidAmount) : entry.row.shareAmount;
    assertShareEditable({ ...entry.row, shareAmount, paidAmount }, entry.share, `${field}.share`, transaction.type);
  }
  assertConfirmed(
    [
      ...desired.map((entry) => {
        if (!entry.row) return null;
        // A cancelled share brought back holds nothing to lose.
        const toCurrency = movesCurrency(entry) && !isCancelled(entry.row) ? transaction.executionCurrency : undefined;
        return consequenceOf(entry.row, entry.share, toCurrency);
      }),
      ...removals.map((row) => consequenceOf(row, null))
    ],
    confirm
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
    const paidAmount = paidOf(entry);
    const paidChanged = !paidAmount.eq(row.paidAmount);
    const moved = movesCurrency(entry);
    const amountChanged = !entry.share.eq(row.shareAmount);
    let acceptance = row.acceptance;
    if (row.userId) {
      const flipped = directionFlip && !isCancelled(row);
      if (row.acceptance === "accepted" && (entry.share.gt(acceptedCeiling(row)) || flipped || moved)) acceptance = "proposed";
      else if (row.acceptance === "rejected" && (amountChanged || moved)) acceptance = "proposed";
    }
    if (amountChanged || paidChanged || moved || acceptance !== row.acceptance) {
      const records = ((amountChanged || moved) && (row.acceptance === "accepted" || mustKeep(row))) || paidChanged;
      const updated = await tx.sharedExpenseParticipant.updateMany({
        where: {
          id: row.id,
          paidAmount: row.paidAmount,
          acceptance: row.acceptance,
          ...(amountChanged || paidChanged || moved
            ? {
                settlementRequests: {
                  none: {
                    status: "pending" as const,
                    id: { notIn: row.settlementRequests.filter((request) => request.status === "pending").map((request) => request.id) }
                  }
                }
              }
            : {})
        },
        data: {
          shareAmount: entry.share,
          paidAmount,
          status: participantStatus(entry.share, paidAmount),
          acceptance,
          ...(moved ? { currency: transaction.executionCurrency } : {}),
          ...(records
            ? {
                corrections: appendCorrection(
                  row,
                  entry.share,
                  paidChanged ? paidAmount : undefined,
                  false,
                  moved ? transaction.executionCurrency : row.currency
                )
              }
            : {})
        }
      });
      if (updated.count !== 1) throw changedWhileEditing();
    }
    // A new currency changes what an unanswered invitee would accept, so they hear it too.
    if (row.userId && acceptance === "proposed" && (row.acceptance !== "proposed" || moved)) {
      notifications.push({
        userId: row.userId,
        senderUserId: ownerUserId,
        type: "shared_expense_updated",
        title: "Shared expense updated",
        message: `${updatedMessage("changed the proposal for")} Your share is now ${moneyText(entry.share, transaction.executionCurrency)}; ${row.acceptance === "proposed" ? "accept or reject it" : "accept it again"}.`,
        metadata: base(existing.id, row.id)
      });
    } else if (row.userId && acceptance === "accepted" && amountChanged) {
      notifications.push(shareChanged(ownerUserId, row, entry.share, title, transaction.type, base(existing.id, row.id)));
    }
  }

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
  await reopenIfNeeded(tx, existing.id);
  await createDedupedNotifications(tx, notifications);
  return publicizeUsers(
    await tx.sharedExpense.findUniqueOrThrow({ where: { id: existing.id }, include: sharedExpenseResponseInclude })
  );
}

function changedWhileEditing() {
  return new HttpError(409, "This shared expense changed while you were editing; please reload");
}

/** The floor a removed share is lowered to: an income-origin share never drops below what was paid plus requested. */
export function lowestShare(row: GuardParticipant, type: string) {
  return type === "income" ? row.paidAmount.plus(pendingRequestAmount(row)) : new Prisma.Decimal(0);
}

/** A settled or cancelled expense with something unpaid again is open. */
async function reopenIfNeeded(tx: Prisma.TransactionClient, sharedExpenseId: string) {
  const unpaid = await tx.sharedExpenseParticipant.count({ where: { sharedExpenseId, status: { not: "paid" } } });
  const live = await tx.sharedExpenseParticipant.count({ where: { sharedExpenseId, shareAmount: { gt: 0 } } });
  if (live === 0) return;
  await tx.sharedExpense.updateMany({
    where: { id: sharedExpenseId, status: { in: unpaid > 0 ? ["settled", "cancelled"] : ["cancelled"] } },
    data: { status: "open" }
  });
}

/** Tells an app user their accepted share was lowered, raised back or cancelled, and what is now owed back to them. */
function shareChanged(
  ownerUserId: string,
  row: { userId: string | null; shareAmount: Prisma.Decimal; paidAmount: Prisma.Decimal; currency: string },
  share: Prisma.Decimal,
  title: string,
  type: string,
  metadata: NotificationInput["metadata"]
): NotificationInput {
  const money = (value: Prisma.Decimal) => moneyText(value, row.currency);
  const change = share.isZero()
    ? `cancelled your share of ${title}.`
    : `changed your share of ${title} from ${money(row.shareAmount)} to ${money(share)}.`;
  const back = type === "expense" && row.paidAmount.gt(share) ? ` ${money(row.paidAmount.minus(share))} is owed back to you.` : "";
  return {
    userId: row.userId!,
    senderUserId: ownerUserId,
    type: "shared_expense_updated",
    title: share.isZero() ? "Share cancelled" : "Share corrected",
    message: `${SENDER_PLACEHOLDER} ${change}${back}`,
    metadata: { ...(metadata as Record<string, string>), corrected: true }
  };
}

/**
 * Ends the sharing of `existing`. Shares that were accepted or paid, or have settlement records, are cancelled and the
 * expense stays with status `cancelled`; an expense with none is removed with the owner's notifications about it. Open
 * reversals stay on a kept expense. No transaction of any user is changed either way, and a change that affects others
 * needs `confirm` (409 `confirmation_required`).
 */
export async function removeSharedExpense(
  tx: Prisma.TransactionClient,
  ownerUserId: string,
  existing: {
    id: string;
    title: string;
    transactionId: string | null;
    transaction?: { type: string } | null;
    originType?: string | null;
    participants: (GuardParticipant & { userId: string | null })[];
  },
  options: { explicitDelete?: boolean; confirm?: string; type?: string } = {}
) {
  const type = options.type ?? existing.transaction?.type ?? existing.originType ?? "expense";
  const live = existing.participants.filter((row) => !isCancelled(row));
  const kept = existing.participants.filter(mustKeep);
  assertConfirmed(
    live.map((row) => consequenceOf(row, mustKeep(row) ? lowestShare(row, type) : null)),
    options.confirm
  );
  const recipients = existing.participants.flatMap((participant) => (participant.userId ? [participant.userId] : []));
  const notice = (userId: string, title: string, message: string): NotificationInput => ({
    userId,
    senderUserId: ownerUserId,
    type: "shared_expense_updated",
    title,
    message,
    metadata: options.explicitDelete ? {} : { transactionId: existing.transactionId }
  });

  if (kept.length === 0) {
    await voidOpenReversals(tx, existing.id);
    await deleteSharedTransactionData(tx, ownerUserId, existing);
    await createDedupedNotifications(
      tx,
      recipients.map((userId) =>
        notice(
          userId,
          options.explicitDelete ? "Shared expense deleted" : "Shared expense removed",
          `${existing.title} ${options.explicitDelete ? "was deleted by its owner" : "is no longer shared"}.`
        )
      )
    );
    return;
  }

  const notifications: NotificationInput[] = [];
  for (const row of existing.participants) {
    if (!mustKeep(row)) {
      await tx.sharedExpenseParticipant.delete({ where: { id: row.id } });
      if (row.userId) notifications.push(notice(row.userId, "Shared expense removed", `${existing.title} is no longer shared.`));
      continue;
    }
    const share = lowestShare(row, type);
    if (share.eq(row.shareAmount)) continue;
    await tx.sharedExpenseParticipant.update({
      where: { id: row.id },
      data: { shareAmount: share, status: participantStatus(share, row.paidAmount), corrections: appendCorrection(row, share) }
    });
    if (row.userId && row.acceptance === "accepted") {
      notifications.push(
        shareChanged(ownerUserId, row, share, existing.title, type, { sharedExpenseId: existing.id, participantId: row.id })
      );
    }
  }
  await tx.sharedExpense.update({ where: { id: existing.id }, data: { status: "cancelled" } });
  await createDedupedNotifications(tx, notifications);
}
