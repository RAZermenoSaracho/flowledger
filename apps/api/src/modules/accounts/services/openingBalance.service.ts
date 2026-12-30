import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { transactionBalanceDelta } from "../../transactions/utils/transactionCalculations.js";
import type { HistoricalImport, OpeningBalanceChange, OpeningBalanceReason } from "../types/openingBalance.types.js";

/**
 * The imported transactions of each account that its bank balance already contains: the provider dates them at or
 * before `ProviderAccount.balanceAsOf`, when that balance was read. Links without the timestamp have none.
 */
export async function loadHistoricalImports(
  userId: string,
  accountIds: string[],
  db: Prisma.TransactionClient = prisma
) {
  const result = new Map<string, HistoricalImport[]>();
  if (accountIds.length === 0) return result;
  const rows = await db.providerImportedTransaction.findMany({
    where: {
      userId,
      transactionId: { not: null },
      providerAccount: { accountId: { in: accountIds }, balanceAsOf: { not: null } }
    },
    select: {
      transactionDate: true,
      providerAccount: { select: { accountId: true, balanceAsOf: true } },
      transaction: {
        select: {
          id: true,
          createdAt: true,
          accountId: true,
          transferToAccountId: true,
          type: true,
          accountAmount: true,
          destinationAmount: true
        }
      }
    }
  });
  for (const { transactionDate, providerAccount, transaction } of rows) {
    const accountId = providerAccount!.accountId!;
    if (!transaction || transactionDate > providerAccount!.balanceAsOf!) continue;
    const delta = transactionBalanceDelta(transaction, accountId);
    if (delta.isZero()) continue;
    const list = result.get(accountId) ?? [];
    list.push({ transactionId: transaction.id, importedAt: transaction.createdAt, delta });
    result.set(accountId, list);
  }
  return result;
}

/** The balance before every recorded transaction: the stored `initialBalance` less what it already contains. */
export function openingBalanceOf(initialBalance: Prisma.Decimal.Value = 0, imports: HistoricalImport[] = []) {
  return imports.reduce((balance, row) => balance.minus(row.delta), new Prisma.Decimal(initialBalance));
}

/** `accounts` with `initialBalance` replaced by {@link openingBalanceOf}, so every balance computed from them counts historical imports once. */
export async function withOpeningBalances<T extends { id: string; initialBalance: Prisma.Decimal }>(
  userId: string,
  accounts: T[]
): Promise<T[]> {
  const imports = await loadHistoricalImports(userId, accounts.map((account) => account.id));
  return accounts.map((account) => ({
    ...account,
    initialBalance: openingBalanceOf(account.initialBalance, imports.get(account.id))
  }));
}

/** Appends one change of an account's stored `initialBalance` to the correction history, keyed by the account id. */
export async function recordOpeningBalanceChange(
  tx: Prisma.TransactionClient,
  userId: string,
  accountId: string,
  previous: Prisma.Decimal,
  corrected: Prisma.Decimal,
  reason: OpeningBalanceReason
) {
  await tx.transactionCorrection.create({
    data: {
      userId,
      transactionId: accountId,
      action: "update",
      previous: { initialBalance: previous.toFixed() },
      corrected: { initialBalance: corrected.toFixed(), reason }
    }
  });
}

/**
 * Every change of each account's opening balance, oldest first, with the value before and after: the stored changes of
 * {@link recordOpeningBalanceChange}, and one entry per import of historical transactions.
 */
export async function loadOpeningBalanceChanges(
  userId: string,
  accounts: { id: string; initialBalance: Prisma.Decimal.Value }[],
  imports: Map<string, HistoricalImport[]>
) {
  const stored = await prisma.transactionCorrection.findMany({
    where: { userId, transactionId: { in: accounts.map((account) => account.id) } },
    orderBy: { createdAt: "asc" }
  });
  return new Map(
    accounts.map((account) => {
      const events: { at: Date; reason: OpeningBalanceChange["reason"]; set?: Prisma.Decimal; delta?: Prisma.Decimal; ids: string[] }[] = [];
      let base = new Prisma.Decimal(account.initialBalance ?? 0);
      let first = true;
      for (const row of stored.filter((candidate) => candidate.transactionId === account.id)) {
        const previous = row.previous as { initialBalance: string };
        const corrected = row.corrected as { initialBalance: string; reason: OpeningBalanceReason };
        if (first) base = new Prisma.Decimal(previous.initialBalance);
        first = false;
        events.push({ at: row.createdAt, reason: corrected.reason, set: new Prisma.Decimal(corrected.initialBalance), ids: [] });
      }
      // Rows created by one import share their timestamp.
      const batches = new Map<number, HistoricalImport[]>();
      for (const row of imports.get(account.id) ?? []) {
        const key = row.importedAt.getTime();
        batches.set(key, [...(batches.get(key) ?? []), row]);
      }
      for (const [at, rows] of batches) {
        events.push({
          at: new Date(at),
          reason: "historical_import",
          delta: rows.reduce((sum, row) => sum.plus(row.delta), new Prisma.Decimal(0)),
          ids: rows.map((row) => row.transactionId)
        });
      }
      let contained = new Prisma.Decimal(0);
      const changes: OpeningBalanceChange[] = events
        .sort((a, b) => a.at.getTime() - b.at.getTime())
        .map((event) => {
          const before = base.minus(contained);
          if (event.set) base = event.set;
          if (event.delta) contained = contained.plus(event.delta);
          return {
            at: event.at,
            reason: event.reason,
            before: before.toFixed(),
            after: base.minus(contained).toFixed(),
            transactionIds: event.ids
          };
        });
      return [account.id, changes] as const;
    })
  );
}
