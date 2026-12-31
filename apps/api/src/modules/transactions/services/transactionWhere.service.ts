import { TRADE_TRANSACTION_TYPES } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import {
  classificationSchema,
  transactionFilterTypeSchema,
  type Classification,
  type TransactionFilterType
} from "@flowledger/shared";
import type { WhereInput } from "datasieve";
import { prisma } from "../../../db/prisma.js";
import type { RawWhereNode } from "../../../db/sieve.types.js";
import type { TransactionRecord, TransactionsQueryInput } from "../types/transactions.types.js";
import { localizeBareDateCondition } from "../utils/dateConditions.js";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";
import { valueCondition } from "./valueCurrency.service.js";

// The one facet DSQL can't express yet: "does this transaction have a
// related-transaction row of type settlement_payment" needs a to-many
// relation filtered by a nested condition, which DSQL has no quantifier
// for (see @razsdev/datasieve-prisma's README "known limitations"). This
// stays a narrow raw-Prisma precompute confined to this
// service — its result (a plain transaction-id list) is folded back into
// the DSQL `where` tree as an ordinary `id in/notIn` condition, so the
// actual query execution still flows entirely through datasieve.
/** Records a settlement request or `settlement_payment` relation names: their settlement mark is locked. */
export const settlementTransactionWhere: Prisma.TransactionWhereInput = {
  OR: [
    { debtorSettlementRequest: { isNot: null } },
    { creditorSettlementRequest: { isNot: null } },
    { relations: { some: { relationType: "settlement_payment" } } },
    { relatedBy: { some: { relationType: "settlement_payment" } } }
  ]
};

/** Whether `id`, a record of `userId`, is named by a settlement, which locks its settlement mark. */
export async function isSettlementLinked(userId: string, id: string) {
  return (await prisma.transaction.count({ where: { id, userId, ...settlementTransactionWhere } })) > 0;
}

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
        { and: [{ field: "type", op: "in", value: [...TRADE_TRANSACTION_TYPES] }, { field: "accountId", op: "isNull" }] },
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
            { field: "type", op: "in", value: ["income", "expense"] },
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
      // A trade takes no category: its account is all it needs.
      { and: [{ field: "type", op: "in", value: [...TRADE_TRANSACTION_TYPES] }, { field: "accountId", op: "isNotNull" }] },
      {
        and: [
          { field: "type", op: "in", value: ["income", "expense"] },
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

  if (node.field === "amountInPreferredCurrency") {
    return valueCondition(userId, node as { field: string; op: string; value?: unknown });
  }

  const localized = localizeBareDateCondition(node, timeZone);
  if (localized !== node) return expandVirtualConditions(localized, userId, cache, timeZone);

  return node as WhereInput<TransactionRecord>;
}

/** The datasieve `where` for `userId`'s transaction query: ownership-scoped, with the virtual fields expanded. */
export async function buildTransactionsWhere(
  userId: string,
  input: TransactionsQueryInput,
  requestTimeZone?: string
): Promise<WhereInput<TransactionRecord>> {
  const cache: SettlementIdsCache = {};
  const timeZone = await resolveEffectiveTimeZone(userId, requestTimeZone);
  const expandedWhere = await expandVirtualConditions(input.where, userId, cache, timeZone);
  const userCondition: WhereInput<TransactionRecord> = {
    field: "userId",
    op: "=",
    value: userId
  };

  return expandedWhere ? { and: [userCondition, expandedWhere] } : userCondition;
}
