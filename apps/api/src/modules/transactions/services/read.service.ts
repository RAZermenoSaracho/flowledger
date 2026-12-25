import { sharedExpenseOrigin } from "../../shared-expenses/utils/sharedExpenseOrigin.js";
import type { PossibleDuplicate } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import {
  classificationSchema,
  transactionFilterTypeSchema,
  type Classification,
  type TransactionFilterType
} from "@flowledger/shared";
import type { WhereInput } from "datasieve";
import { prisma } from "../../../db/prisma.js";
import { createSieve } from "../../../db/sieve.js";
import type { RawWhereNode } from "../../../db/sieve.types.js";
import { notFound } from "../../../utils/httpError.js";
import { parseQueryParam } from "../../../utils/parseQueryParam.js";
import type {
  ImportedTransactionsQueryInput,
  RelatedSettlementRow,
  RelatedTransactionRow,
  SettlementOriginSummary,
  TransactionRecord,
  TransactionsQueryInput
} from "../types/transactions.types.js";
import {
  importedTransactionInclude,
  resolveImportedTransactionIds
} from "../utils/importedTransactionQuery.js";
import { withSettlementDeletionFlags } from "../../debts/utils/settlementDeletion.js";
import { publicUserSelect, publicizeUsers, toPublicUser } from "../../users/utils/publicUser.js";
import { boundedPagination, MAX_TRANSACTION_PAGE_SIZE } from "../utils/boundedPagination.js";
import { localizeBareDateCondition } from "../utils/dateConditions.js";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";

const transactionsSieve = createSieve(prisma.transaction, {
  maxPageSize: MAX_TRANSACTION_PAGE_SIZE
});

// The one facet DSQL can't express yet: "does this transaction have a
// related-transaction row of type settlement_payment" needs a to-many
// relation filtered by a nested condition, which DSQL has no quantifier
// for (see @razsdev/datasieve-prisma's README "known limitations"). This
// stays a narrow, unexported raw-Prisma precompute confined to this
// service — its result (a plain transaction-id list) is folded back into
// the DSQL `where` tree as an ordinary `id in/notIn` condition, so the
// actual query execution still flows entirely through datasieve.
const settlementTransactionWhere: Prisma.TransactionWhereInput = {
  OR: [
    { debtorSettlementRequest: { isNot: null } },
    { creditorSettlementRequest: { isNot: null } },
    { relations: { some: { relationType: "settlement_payment" } } },
    { relatedBy: { some: { relationType: "settlement_payment" } } }
  ]
};

async function getSettlementTransactionIds(userId: string) {
  const rows = await prisma.transaction.findMany({
    where: { userId, ...settlementTransactionWhere },
    select: { id: true }
  });
  return rows.map((row) => row.id);
}

// Settlement-transaction ids are looked up at most once per request,
// even if `transactionFilterType` appears more than once in the tree
// (e.g. `settlement` nested in one branch, `normal` in another).
type SettlementIdsCache = { promise?: Promise<string[]> };

function getCachedSettlementTransactionIds(userId: string, cache: SettlementIdsCache) {
  cache.promise ??= getSettlementTransactionIds(userId);
  return cache.promise;
}

async function transactionFilterTypeCondition(
  userId: string,
  transactionFilterType: TransactionFilterType,
  cache: SettlementIdsCache
): Promise<WhereInput<TransactionRecord>> {
  if (transactionFilterType === "expenseOffset") {
    return { field: "expenseOffsetCategoryId", op: "isNotNull" };
  }

  if (transactionFilterType === "settlement") {
    const ids = await getCachedSettlementTransactionIds(userId, cache);
    return { field: "id", op: "in", value: ids };
  }

  const ids = await getCachedSettlementTransactionIds(userId, cache);
  return {
    and: [
      { field: "id", op: "notIn", value: ids },
      { field: "expenseOffsetCategoryId", op: "isNull" }
    ]
  };
}

function classificationCondition(
  classification: Classification
): WhereInput<TransactionRecord> {
  if (classification === "needsClassification") {
    return {
      or: [
        {
          and: [
            { field: "type", op: "=", value: "transfer" },
            {
              or: [
                { field: "accountId", op: "isNull" },
                { field: "transferToAccountId", op: "isNull" }
              ]
            }
          ]
        },
        {
          and: [
            { field: "type", op: "!=", value: "transfer" },
            {
              or: [
                { field: "accountId", op: "isNull" },
                {
                  and: [
                    { field: "categoryId", op: "isNull" },
                    {
                      not: {
                        and: [
                          { field: "type", op: "=", value: "income" },
                          { field: "account.type", op: "=", value: "credit_card" }
                        ]
                      }
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    };
  }

  return {
    or: [
      {
        and: [
          { field: "type", op: "=", value: "transfer" },
          { field: "accountId", op: "isNotNull" },
          { field: "transferToAccountId", op: "isNotNull" }
        ]
      },
      {
        and: [
          { field: "type", op: "!=", value: "transfer" },
          { field: "accountId", op: "isNotNull" },
          { field: "categoryId", op: "isNotNull" }
        ]
      }
    ]
  };
}

// `where` arrives as a RawWhereNode — a DSQL-shaped tree that may contain
// leaf conditions on two virtual field names ("classification",
// "transactionFilterType") which aren't real Transaction columns. Rather
// than treating those as a separate top-level extension (which would
// only ever apply as a whole-query AND, unable to sit inside an OR or a
// nested AND the way the frontend's domain builder lets a user place any
// other condition), this walks the tree and rewrites each such leaf,
// in place, into the real WhereInput<TransactionRecord> fragment it
// means — preserving exactly where the user put it in the and/or nesting.
// Every other leaf condition passes through untouched, trusted to
// datasieve's own parse/validate pipeline the same as before.
async function expandVirtualConditions(
  node: RawWhereNode | undefined,
  userId: string,
  cache: SettlementIdsCache,
  timeZone: string
): Promise<WhereInput<TransactionRecord> | undefined> {
  if (!node) return undefined;

  if ("and" in node) {
    const children = await Promise.all(
      node.and.map((child) => expandVirtualConditions(child, userId, cache, timeZone))
    );
    return { and: children.filter((child) => child !== undefined) };
  }

  if ("or" in node) {
    const children = await Promise.all(
      node.or.map((child) => expandVirtualConditions(child, userId, cache, timeZone))
    );
    return { or: children.filter((child) => child !== undefined) };
  }

  if ("not" in node) {
    const inner = await expandVirtualConditions(node.not, userId, cache, timeZone);
    return inner ? { not: inner } : undefined;
  }

  if (node.field === "classification") {
    return classificationCondition(classificationSchema.parse(node.value));
  }

  if (node.field === "transactionFilterType") {
    return transactionFilterTypeCondition(
      userId,
      transactionFilterTypeSchema.parse(node.value),
      cache
    );
  }

  const localized = localizeBareDateCondition(node, timeZone);
  if (localized !== node) return expandVirtualConditions(localized, userId, cache, timeZone);

  return node as WhereInput<TransactionRecord>;
}

async function buildTransactionsWhere(
  userId: string,
  input: TransactionsQueryInput
): Promise<WhereInput<TransactionRecord>> {
  const cache: SettlementIdsCache = {};
  const timeZone = await resolveEffectiveTimeZone(userId);
  const expandedWhere = await expandVirtualConditions(input.where, userId, cache, timeZone);
  const userCondition: WhereInput<TransactionRecord> = {
    field: "userId",
    op: "=",
    value: userId
  };

  return expandedWhere ? { and: [userCondition, expandedWhere] } : userCondition;
}

const transactionInclude = {
  account: true,
  transferToAccount: true,
  category: true,
  expenseOffsetCategory: true,
  group: true,
  providerImportedTransaction: { select: { transactionDate: true } }
} as const;

/** Lists `userId`'s transactions matching the DSQL expression in `rawQuery` (the decoded `query` request param). `meta.truncated` is true when a request without pagination matched more rows than `MAX_TRANSACTION_PAGE_SIZE`. */
export async function listTransactions(userId: string, rawQuery: string | undefined) {
  const input = parseQueryParam<TransactionsQueryInput>(rawQuery, "transactions");
  const where = await buildTransactionsWhere(userId, input);

  // No fallback for sort: an omission reaches datasieve as an omission, and the
  // frontend supplies its own default (e.g. date desc) when building the request.
  const result = await transactionsSieve.query<TransactionRecord>({
    where,
    // Records saved without a value sort last in both directions.
    sort: input.sort?.map((entry) => (entry.field === "amountInPreferredCurrency" ? { ...entry, nulls: "last" as const } : entry)),
    pagination: boundedPagination(input.pagination),
    include: transactionInclude
  });

  return {
    ...result,
    meta: {
      ...result.meta,
      truncated: !input.pagination && (result.meta.total ?? 0) > MAX_TRANSACTION_PAGE_SIZE
    }
  };
}

/** Returns income/expense/balance totals for `userId`'s transactions matching the DSQL expression in `rawQuery`. Records saved without a value are left out, which `partial`, `excluded` (their currencies) and `disclosures` say. */
export async function getTransactionsSummary(
  userId: string,
  rawQuery: string | undefined
) {
  const input = parseQueryParam<TransactionsQueryInput>(rawQuery, "transactions");
  const where = await buildTransactionsWhere(userId, input);

  const totalsQuery = (queryWhere: WhereInput<TransactionRecord>) =>
    transactionsSieve.query<TransactionRecord>({
      where: queryWhere,
      groupBy: { fields: ["type"] },
      aggregations: [{ fn: "sum", field: "amountInPreferredCurrency", alias: "total" }]
    });
  // Income on a credit-card account is a debt credit, not income; unlinked income still counts.
  const [result, incomeResult, unpricedResult] = await Promise.all([
    totalsQuery(where),
    totalsQuery({
      and: [
        where,
        { field: "type", op: "=", value: "income" },
        {
          or: [
            { field: "accountId", op: "isNull" },
            { field: "account.type", op: "!=", value: "credit_card" }
          ]
        }
      ]
    }),
    transactionsSieve.query<TransactionRecord>({
      where: {
        and: [
          where,
          { field: "amountInPreferredCurrency", op: "isNull" },
          { field: "type", op: "!=", value: "transfer" }
        ]
      },
      groupBy: { fields: ["executionCurrency"] },
      aggregations: [{ fn: "sum", field: "amount", alias: "total" }]
    })
  ]);

  // Not serialize(): its JSON replacer never sees Decimal (toJSON runs first); sums are rebuilt exactly below.
  const rows = result.data as unknown as {
    type: "income" | "expense" | "transfer";
    total: unknown;
  }[];
  const incomeRows = incomeResult.data as unknown as typeof rows;
  const income = new Prisma.Decimal(
    String(incomeRows.find((row) => row.type === "income")?.total ?? 0)
  );
  const expenses = new Prisma.Decimal(
    String(rows.find((row) => row.type === "expense")?.total ?? 0)
  );

  const excluded = (unpricedResult.data as unknown as { executionCurrency: string }[])
    .map((row) => row.executionCurrency)
    .sort();

  return {
    income: income.toNumber(),
    expenses: expenses.toNumber(),
    balance: income.minus(expenses).toNumber(),
    partial: excluded.length > 0,
    excluded,
    disclosures: excluded.length ? (["rates_missing"] as const) : []
  };
}

/** Fetches one transaction by id, scoped to `userId`, with its account/category/group relations and settlement/shared-expense data. */
export async function getTransactionById(userId: string, id: string) {
  const transaction = await prisma.transaction.findFirst({
    where: { id, userId },
    include: {
      account: true,
      transferToAccount: true,
      category: true,
      expenseOffsetCategory: true,
      group: true,
      providerImportedTransaction: { select: { transactionDate: true } },
      sharedExpense: { include: { participants: { include: { user: { select: publicUserSelect } } } } }
    }
  });

  if (!transaction) throw notFound("Transaction");
  return publicizeUsers({ ...transaction, ...(await loadRelatedTransactions(userId, id)) });
}

const relatedTransactionSelect = {
  id: true,
  userId: true,
  name: true,
  amount: true,
  executionCurrency: true,
  type: true,
  date: true
} as const;

/**
 * Derives the Related tabs from the SettlementRequest chain, never from `TransactionRelation` (whose rows point at
 * the counterparty's transaction). Everything returned is scoped to `userId`: an original expense lists every
 * settlement request of its participants (with only the viewer's own settlement transaction); a settlement lists its
 * original only when the viewer owns it, otherwise a non-navigable {@link SettlementOriginSummary}.
 */
async function loadRelatedTransactions(
  userId: string,
  id: string
): Promise<{
  relatedTransactions: RelatedTransactionRow[];
  relatedSettlements: RelatedSettlementRow[];
  settlementOrigin: SettlementOriginSummary | null;
}> {
  const requests = await prisma.settlementRequest.findMany({
    where: {
      OR: [
        { debtorTransactionId: id, debtorUserId: userId },
        { creditorTransactionId: id, creditorUserId: userId },
        { sharedExpenseParticipant: { sharedExpense: { transactionId: id, ownerUserId: userId } } }
      ]
    },
    orderBy: { createdAt: "asc" },
    include: {
      debtor: { select: publicUserSelect },
      creditor: { select: publicUserSelect },
      debtorTransaction: { select: relatedTransactionSelect },
      creditorTransaction: { select: relatedTransactionSelect },
      sharedExpenseParticipant: {
        include: {
          sharedExpense: {
            include: { transaction: { select: relatedTransactionSelect }, owner: { select: publicUserSelect } }
          }
        }
      }
    }
  });

  const origins = new Map<string, RelatedTransactionRow>();
  const settlements = new Map<string, RelatedSettlementRow>();
  let settlementOrigin: SettlementOriginSummary | null = null;

  for (const request of requests) {
    const expense = request.sharedExpenseParticipant.sharedExpense;
    if (expense.transactionId === id) {
      const viewerIsCreditor = request.creditorUserId === userId;
      const own = viewerIsCreditor ? request.creditorTransaction : request.debtorTransaction;
      const { debtorTransactionDeleted, creditorTransactionDeleted } = withSettlementDeletionFlags(request);
      settlements.set(request.id, {
        id: request.id,
        status: request.status,
        amount: request.amount.toFixed(),
        currency: request.sharedExpenseParticipant.currency,
        createdAt: request.createdAt,
        approvedAt: request.approvedAt,
        counterparty: toPublicUser(viewerIsCreditor ? request.debtor : request.creditor),
        participantId: request.sharedExpenseParticipantId,
        debtorTransactionDeleted,
        creditorTransactionDeleted,
        transaction:
          own && own.userId === userId && own.id !== id
            ? { id: own.id, description: own.name, date: own.date, type: own.type }
            : null
      });
    } else if (expense.transaction && expense.transaction.userId === userId) {
      const tx = expense.transaction;
      origins.set(tx.id, {
        id: tx.id,
        description: tx.name,
        amount: tx.amount.toFixed(),
        currency: tx.executionCurrency,
        date: tx.date,
        type: tx.type,
        relation: "origin"
      });
    } else if (expense.ownerUserId !== userId) {
      const origin = sharedExpenseOrigin(expense);
      settlementOrigin = {
        title: expense.title,
        amount: expense.totalAmount.toFixed(),
        currency: origin.currency ?? request.sharedExpenseParticipant.currency,
        date: expense.transaction?.date ?? expense.createdAt,
        type: origin.type ?? "expense",
        owner: toPublicUser(expense.owner),
        originTransactionDeleted: origin.deleted
      };
    }
  }

  return {
    relatedTransactions: [...origins.values()],
    relatedSettlements: [...settlements.values()],
    settlementOrigin
  };
}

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
