import type { PossibleDuplicate } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { parseQueryParam } from "../../../utils/parseQueryParam.js";
import type { ImportedTransactionsQueryInput } from "../types/transactions.types.js";
import { importedTransactionInclude, resolveImportedTransactionIds } from "../utils/importedTransactionQuery.js";

// `resolveImportedTransactionIds` only resolves *which* ids match (DSQL
// filtering/sorting); the actual response is hydrated via a second,
// raw-Prisma fetch using the same `importedTransactionInclude` create/
// update services already rely on — see `ImportedTransactionRecord`'s doc
// comment for why this stays two steps instead of one DSQL `include`.
async function hydrateImportedTransactions(orderedIds: string[]) {
  if (orderedIds.length === 0) return [];

  const rows = await prisma.providerImportedTransaction.findMany({
    where: { id: { in: orderedIds } },
    include: importedTransactionInclude
  });
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  return orderedIds.flatMap((id) => {
    const row = rowsById.get(id);
    return row ? [row] : [];
  });
}

const DUPLICATE_WINDOW_MS = 5 * 86_400_000;
const MAX_POSSIBLE_DUPLICATES = 3;

type ImportedRowWithDuplicates<T> = T & { possibleDuplicates: PossibleDuplicate[] };

/**
 * Attaches `possibleDuplicates` to each row: for pending rows, up to 3 unlinked transactions of the same owner that
 * involve the row's linked account, applied |amount| equal to the row's, dated within +/-5 days (closest first).
 * Other rows get `[]`. One batched query per call regardless of page size.
 */
async function attachPossibleDuplicates<
  T extends {
    status: string;
    amount: Prisma.Decimal;
    transactionDate: Date;
    providerAccount: { accountId: string | null } | null;
  }
>(userId: string, rows: T[]): Promise<ImportedRowWithDuplicates<T>[]> {
  const pending = rows.filter(
    (row) => row.status === "pending" && row.providerAccount?.accountId
  );
  if (pending.length === 0) {
    return rows.map((row) => ({ ...row, possibleDuplicates: [] }));
  }

  const accountIds = [...new Set(pending.map((row) => row.providerAccount!.accountId!))];
  const times = pending.map((row) => row.transactionDate.getTime());
  const candidates = await prisma.transaction.findMany({
    where: {
      userId,
      providerImportedTransaction: null,
      date: {
        gte: new Date(Math.min(...times) - DUPLICATE_WINDOW_MS),
        lte: new Date(Math.max(...times) + DUPLICATE_WINDOW_MS)
      },
      OR: [
        { accountId: { in: accountIds } },
        { transferToAccountId: { in: accountIds } }
      ]
    },
    select: {
      id: true,
      name: true,
      date: true,
      accountId: true,
      transferToAccountId: true,
      accountAmount: true,
      destinationAmount: true
    }
  });

  return rows.map((row) => {
    const accountId = row.providerAccount?.accountId;
    if (row.status !== "pending" || !accountId) return { ...row, possibleDuplicates: [] };

    const target = new Prisma.Decimal(row.amount).abs();
    const matches = candidates.flatMap((candidate) => {
      const distance = Math.abs(candidate.date.getTime() - row.transactionDate.getTime());
      if (distance > DUPLICATE_WINDOW_MS) return [];
      const applied = [
        candidate.accountId === accountId ? candidate.accountAmount : null,
        candidate.transferToAccountId === accountId ? candidate.destinationAmount : null
      ].find((value) => value != null && new Prisma.Decimal(value).abs().eq(target));
      if (applied == null) return [];
      return [{ distance, duplicate: {
        id: candidate.id,
        name: candidate.name,
        date: candidate.date.toISOString(),
        amount: new Prisma.Decimal(applied).abs().toString()
      } }];
    });
    matches.sort((a, b) => a.distance - b.distance);
    return {
      ...row,
      possibleDuplicates: matches.slice(0, MAX_POSSIBLE_DUPLICATES).map((m) => m.duplicate)
    };
  });
}

/** Lists `userId`'s provider-imported transactions matching the DSQL expression in `rawQuery`, alongside total and pending counts. */
export async function listImportedTransactions(
  userId: string,
  rawQuery: string | undefined
) {
  const input = parseQueryParam<ImportedTransactionsQueryInput>(rawQuery, "imported-transactions");
  const { ids, total } = await resolveImportedTransactionIds(
    userId,
    input.where,
    input.sort ?? [{ field: "transactionDate", direction: "desc" }],
    input.pagination
  );

  const [importedTransactions, pendingCount] = await Promise.all([
    hydrateImportedTransactions(ids),
    prisma.providerImportedTransaction.count({
      where: { userId, status: "pending" }
    })
  ]);

  return {
    importedTransactions: await attachPossibleDuplicates(userId, importedTransactions),
    total,
    pendingCount
  };
}

/** Counts `userId`'s imported transactions still awaiting review. */
export async function getImportedTransactionsPendingCount(userId: string) {
  return prisma.providerImportedTransaction.count({
    where: { userId, status: "pending" }
  });
}
