import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { transactionBalanceDelta } from "../../transactions/utils/transactionCalculations.js";
import type { ContainedDeltas, OpeningBalanceChange, OpeningBalanceReason } from "../types/openingBalance.types.js";

/** When each account's bank balance was last fetched and linked; accounts without that time are absent. */
async function loadBalanceTimes(tx: Prisma.TransactionClient, userId: string, accountIds: string[]) {
  const links = await tx.providerAccount.findMany({
    where: { userId, accountId: { in: accountIds }, balanceAsOf: { not: null } },
    select: { accountId: true, balanceAsOf: true },
    orderBy: { balanceAsOf: "asc" }
  });
  return new Map(links.map((link) => [link.accountId!, link.balanceAsOf!]));
}

/**
 * What the bank balances already contain of the imported transactions among `transactionIds`, per account: each leg
 * whose own account's balance was fetched at or after the provider's date of the row.
 */
async function loadContainedDeltas(
  tx: Prisma.TransactionClient,
  userId: string,
  transactionIds: string[]
): Promise<ContainedDeltas> {
  const result: ContainedDeltas = new Map();
  const rows = await tx.providerImportedTransaction.findMany({
    where: { userId, transactionId: { in: transactionIds } },
    select: {
      transactionDate: true,
      transaction: {
        select: {
          id: true,
          accountId: true,
          transferToAccountId: true,
          type: true,
          accountAmount: true,
          destinationAmount: true
        }
      }
    }
  });
  if (rows.length === 0) return result;
  const legs = (row: (typeof rows)[number]) =>
    [row.transaction?.accountId, row.transaction?.transferToAccountId].filter((id): id is string => Boolean(id));
  const times = await loadBalanceTimes(tx, userId, rows.flatMap(legs));
  for (const row of rows) {
    for (const accountId of new Set(legs(row))) {
      const fetchedAt = times.get(accountId);
      if (!fetchedAt || row.transactionDate > fetchedAt) continue;
      const delta = transactionBalanceDelta(row.transaction!, accountId);
      if (delta.isZero()) continue;
      const list = result.get(accountId) ?? [];
      list.push({ transactionId: row.transaction!.id, delta });
      result.set(accountId, list);
    }
  }
  return result;
}

/** Appends one change of an account's `initialBalance` (its opening balance) to the correction history, keyed by the account id. */
export async function recordOpeningBalanceChange(
  tx: Prisma.TransactionClient,
  userId: string,
  accountId: string,
  previous: Prisma.Decimal,
  corrected: Prisma.Decimal,
  reason: OpeningBalanceReason,
  transactionIds: string[] = []
) {
  await tx.transactionCorrection.create({
    data: {
      userId,
      transactionId: accountId,
      action: "update",
      previous: { initialBalance: previous.toFixed() },
      corrected: { initialBalance: corrected.toFixed(), reason, transactionIds }
    }
  });
}

/**
 * Runs `mutate` (which creates, edits or deletes `transactionIds` through `tx`) without moving any current balance for
 * what a bank balance already contains: each affected account's opening balance absorbs the difference, and the change
 * is recorded in the same database transaction.
 */
export async function keepingBankBalances<T>(
  tx: Prisma.TransactionClient,
  userId: string,
  transactionIds: string[],
  reason: OpeningBalanceReason,
  mutate: () => Promise<T>
): Promise<T> {
  const before = await loadContainedDeltas(tx, userId, transactionIds);
  const result = await mutate();
  const after = await loadContainedDeltas(tx, userId, transactionIds);
  const total = (deltas: ContainedDeltas, accountId: string) =>
    (deltas.get(accountId) ?? []).reduce((sum, row) => sum.plus(row.delta), new Prisma.Decimal(0));

  for (const accountId of new Set([...before.keys(), ...after.keys()])) {
    const difference = total(after, accountId).minus(total(before, accountId));
    if (difference.isZero()) continue;
    // A relative write, so a concurrent change of the same account cannot be lost or recorded wrongly.
    const { initialBalance } = await tx.account.update({
      where: { id: accountId, userId },
      data: { initialBalance: { decrement: difference } },
      select: { initialBalance: true }
    });
    const ids = [...new Set([...(before.get(accountId) ?? []), ...(after.get(accountId) ?? [])].map((row) => row.transactionId))];
    await recordOpeningBalanceChange(tx, userId, accountId, initialBalance.plus(difference), initialBalance, reason, ids);
  }
  return result;
}

/** The recorded opening-balance changes of each account, oldest first. */
export async function loadOpeningBalanceChanges(userId: string, accountIds: string[]) {
  const stored = await prisma.transactionCorrection.findMany({
    where: { userId, transactionId: { in: accountIds } },
    orderBy: { createdAt: "asc" }
  });
  const result = new Map<string, OpeningBalanceChange[]>();
  for (const row of stored) {
    const previous = row.previous as { initialBalance: string };
    const corrected = row.corrected as { initialBalance: string; reason: OpeningBalanceReason; transactionIds: string[] };
    const list = result.get(row.transactionId) ?? [];
    list.push({
      at: row.createdAt,
      reason: corrected.reason,
      before: previous.initialBalance,
      after: corrected.initialBalance,
      transactionIds: corrected.transactionIds
    });
    result.set(row.transactionId, list);
  }
  return result;
}
