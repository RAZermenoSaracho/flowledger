import { sharedExpenseOrigin } from "../../shared-expenses/utils/sharedExpenseOrigin.js";
import { Prisma } from "@prisma/client";
import type { WhereInput } from "datasieve";
import { LIST_QUERY_FIELDS } from "@flowledger/shared";
import { prisma } from "../../../db/prisma.js";
import { createSieve } from "../../../db/sieve.js";
import { notFound } from "../../../utils/httpError.js";
import { parseQueryParam } from "../../../utils/parseQueryParam.js";
import type {
  RelatedSettlementRow,
  RelatedTransactionRow,
  SettlementOriginSummary,
  TransactionRecord,
  TransactionsQueryInput
} from "../types/transactions.types.js";
import { withSettlementDeletionFlags } from "../../debts/utils/settlementDeletion.js";
import { publicUserSelect, publicizeUsers, toPublicUser } from "../../users/utils/publicUser.js";
import { boundedPagination, MAX_TRANSACTION_PAGE_SIZE } from "../utils/boundedPagination.js";
import { buildTransactionsWhere, isSettlementLinked } from "./transactionWhere.service.js";

const transactionInclude = {
  account: true,
  transferToAccount: true,
  category: true,
  expenseOffsetCategory: true,
  group: true,
  providerImportedTransaction: { select: { transactionDate: true } }
} as const;

/** A member who left still lists their records; done here because the query engine drops Prisma's `omit`. */
function withoutGroupCurrency(row: TransactionRecord & { group?: { currency?: string | null } | null }): TransactionRecord {
  if (!row.group) return row;
  const { currency: _currency, ...group } = row.group as NonNullable<TransactionRecord["group"]> & { currency?: string | null };
  return { ...row, group };
}

const transactionsSieve = createSieve(prisma.transaction, {
  fields: LIST_QUERY_FIELDS.transactions,
  include: transactionInclude,
  maxPageSize: MAX_TRANSACTION_PAGE_SIZE
});
// Totals group and sum the rows, so they take no include.
const totalsSieve = createSieve(prisma.transaction, { fields: LIST_QUERY_FIELDS.transactions });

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
    pagination: boundedPagination(input.pagination)
  });

  return {
    ...result,
    data: result.data.map(withoutGroupCurrency),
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
    totalsSieve.query<TransactionRecord>({
      where: queryWhere,
      groupBy: { fields: ["type"] },
      aggregations: [{ fn: "sum", field: "amountInPreferredCurrency", alias: "total" }]
    });
  // Income on a credit-card account is a debt credit, not income; unlinked income still counts.
  const counted: WhereInput<TransactionRecord> = { and: [where, { field: "isSettlement", op: "=", value: false }] };
  const [result, incomeResult, unpricedResult] = await Promise.all([
    totalsQuery(counted),
    totalsQuery({
      and: [
        counted,
        { field: "type", op: "=", value: "income" },
        {
          or: [
            { field: "accountId", op: "isNull" },
            { field: "account.type", op: "!=", value: "credit_card" }
          ]
        }
      ]
    }),
    totalsSieve.query<TransactionRecord>({
      where: {
        and: [
          counted,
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
      group: { omit: { currency: true } },
      providerImportedTransaction: { select: { transactionDate: true } },
      sharedExpense: { include: { participants: { include: { user: { select: publicUserSelect } } } } }
    }
  });

  if (!transaction) throw notFound("Transaction");
  return publicizeUsers({
    ...transaction,
    settlementMarkLocked: await isSettlementLinked(userId, id),
    ...(await loadRelatedTransactions(userId, id))
  });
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
