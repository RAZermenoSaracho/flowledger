import type { TransactionType } from "@flowledger/shared";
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
import { createDisplayConverter } from "../../currencies/utils/displayConverter.js";
import { listByValue, valueTargetCurrency } from "./valueCurrency.service.js";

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
export async function listTransactions(userId: string, rawQuery: string | undefined, timeZone?: string) {
  const input = parseQueryParam<TransactionsQueryInput>(rawQuery, "transactions");
  const where = await buildTransactionsWhere(userId, input, timeZone);

  // No fallback for sort: an omission reaches datasieve as an omission, and the
  // frontend supplies its own default (e.g. date desc) when building the request.
  const pagination = boundedPagination(input.pagination);
  const query = { where, sort: input.sort, pagination };
  const result =
    Array.isArray(input.sort) && input.sort.some((key) => key?.field === "amountInPreferredCurrency")
      ? await listByValue(userId, query, transactionsSieve)
      : await transactionsSieve.query<TransactionRecord>(query);

  return {
    ...result,
    data: result.data.map(withoutGroupCurrency),
    meta: {
      ...result.meta,
      truncated: !input.pagination && (result.meta.total ?? 0) > MAX_TRANSACTION_PAGE_SIZE
    }
  };
}

/**
 * Income/expense/balance totals of `userId`'s transactions matching the DSQL expression in `rawQuery`, in `currency` (the preferred
 * one, USD without it). Values are summed per currency and converted once at the current rate; a value of unknown currency is
 * replaced by the original amount. `estimated` says a conversion was needed. Records without a value or a rate are left out, which
 * `partial`, `excluded` (their currencies) and `disclosures` say; `disclosures` also says when a rate is outdated, and `pricesAsOf`
 * when the oldest one used was fetched. `byCurrency` adds the same records' original amounts per currency they happened in,
 * unconverted, including those with no value.
 */
export async function getTransactionsSummary(
  userId: string,
  rawQuery: string | undefined,
  timeZone?: string
) {
  const input = parseQueryParam<TransactionsQueryInput>(rawQuery, "transactions");
  const [where, currency] = await Promise.all([buildTransactionsWhere(userId, input, timeZone), valueTargetCurrency(userId)]);

  const totalsQuery = (queryWhere: WhereInput<TransactionRecord>, value: "isNotNull" | "isNull" = "isNotNull") =>
    totalsSieve.query<TransactionRecord>({
      where: { and: [queryWhere, { field: "amountInPreferredCurrency", op: value }] },
      groupBy: { fields: ["type", "valueCurrency", "executionCurrency"] },
      aggregations: [
        { fn: "sum", field: "amountInPreferredCurrency", alias: "total" },
        { fn: "sum", field: "amount", alias: "original" }
      ]
    });
  // Income on a credit-card account, or unlinked from a deleted one, is a debt credit, not income.
  const counted: WhereInput<TransactionRecord> = { and: [where, { field: "isSettlement", op: "=", value: false }] };
  const countedIncome: WhereInput<TransactionRecord> = {
    and: [
      counted,
      { field: "type", op: "=", value: "income" },
      {
        or: [
          {
            and: [
              { field: "accountId", op: "isNull" },
              { field: "creditCardKind", op: "isNull" },
              { field: "fromDeletedCard", op: "=", value: false }
            ]
          },
          { field: "account.type", op: "!=", value: "credit_card" }
        ]
      }
    ]
  };
  const [result, incomeResult, unpricedResult, unpricedIncomeResult] = await Promise.all([
    totalsQuery(counted),
    totalsQuery(countedIncome),
    totalsQuery({ and: [counted, { field: "type", op: "in", value: ["income", "expense"] }] }, "isNull"),
    totalsQuery(countedIncome, "isNull")
  ]);

  // Not serialize(): its JSON replacer never sees Decimal (toJSON runs first); sums are rebuilt exactly below.
  type Row = {
    type: TransactionType;
    valueCurrency: string | null;
    executionCurrency: string;
    total: unknown;
    original: unknown;
  };
  const converter = createDisplayConverter(currency);
  let estimated = false;
  const totalOf = async (rows: Row[], type: Row["type"]) => {
    const perCurrency = new Map<string, Prisma.Decimal>();
    for (const row of rows.filter((candidate) => candidate.type === type)) {
      const from = row.valueCurrency ?? row.executionCurrency;
      const sum = new Prisma.Decimal(String((row.valueCurrency ? row.total : row.original) ?? 0));
      perCurrency.set(from, sum.plus(perCurrency.get(from) ?? 0));
    }
    let total = new Prisma.Decimal(0);
    for (const [from, sum] of perCurrency) {
      const { value } = await converter.convert(sum, from);
      if (value === null) continue;
      if (from !== currency && !sum.isZero()) estimated = true;
      total = total.plus(value);
    }
    return total;
  };
  const income = await totalOf(incomeResult.data as unknown as Row[], "income");
  const expenses = await totalOf(result.data as unknown as Row[], "expense");

  const originals = new Map<string, { income: Prisma.Decimal; expenses: Prisma.Decimal }>();
  const addOriginals = (rows: unknown, type: "income" | "expense") => {
    for (const row of (rows as Row[]).filter((candidate) => candidate.type === type)) {
      const sums = originals.get(row.executionCurrency) ?? { income: new Prisma.Decimal(0), expenses: new Prisma.Decimal(0) };
      const key = type === "income" ? "income" : "expenses";
      sums[key] = sums[key].plus(String(row.original ?? 0));
      originals.set(row.executionCurrency, sums);
    }
  };
  addOriginals(incomeResult.data, "income");
  addOriginals(unpricedIncomeResult.data, "income");
  addOriginals(result.data, "expense");
  addOriginals(unpricedResult.data, "expense");

  const notes = converter.notes();
  const excluded = [
    ...new Set([
      ...(unpricedResult.data as unknown as Row[]).map((row) => row.executionCurrency),
      ...notes.excluded
    ])
  ].sort();

  return {
    currency,
    income: income.toNumber(),
    expenses: expenses.toNumber(),
    balance: income.minus(expenses).toNumber(),
    byCurrency: [...originals]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([from, sums]) => ({ currency: from, income: sums.income.toNumber(), expenses: sums.expenses.toNumber() })),
    estimated,
    partial: excluded.length > 0,
    excluded,
    ...(notes.pricesAsOf ? { pricesAsOf: notes.pricesAsOf } : {}),
    disclosures: [
      ...(excluded.length ? (["rates_missing"] as const) : []),
      ...notes.disclosures.filter((disclosure) => disclosure === "stale_prices")
    ]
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
