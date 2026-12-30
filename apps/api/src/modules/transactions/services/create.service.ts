import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { conflict } from "../../../utils/httpError.js";
import { isBareDate, resolveDateInput, type TransactionInput } from "@flowledger/shared";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";
import { createSharedExpenseForTransaction } from "../../shared-expenses/services/create.service.js";
import { prepareTransactionInput } from "./prepareTransaction.service.js";

const createdTransactionInclude = {
  account: true,
  transferToAccount: true,
  category: true,
  expenseOffsetCategory: true,
  // Members who left still read their own records, so the group's settings stay out.
  group: { omit: { currency: true } },
  sharedExpense: { include: { participants: true } }
} satisfies Prisma.TransactionInclude;

/** The transaction an earlier create with this key produced, or `null` for an unused key. Throws 409 when that create had a different payload. */
async function findIdempotentTransaction(userId: string, key: string, requestHash: string) {
  const used = await prisma.transactionIdempotencyKey.findUnique({
    where: { userId_key: { userId, key } },
    include: { transaction: { include: createdTransactionInclude } }
  });
  if (!used) return null;
  if (used.requestHash !== requestHash) throw conflict("Idempotency key was already used with a different payload");
  return used.transaction;
}

/**
 * Validates relations (account/category/group/transfer/expense-offset) and creates a transaction (a bare `date` becomes 12:00 local in the effective time zone: `body.timeZone`, else the profile zone, else UTC), optionally with an attached shared expense. When `tx` is given the write runs on that client instead of opening its own transaction, so the caller can commit it atomically with other writes.
 *
 * With `idempotencyKey`, a user creates at most one transaction per key: repeating it with the same `body` returns the original without validating or writing anything, and with a different one throws 409. A rejected create leaves the key unused. Not supported together with `tx`, whose transaction a lost key race would abort.
 */
export async function createTransaction(
  userId: string,
  body: TransactionInput,
  tx?: Prisma.TransactionClient,
  idempotencyKey?: string
) {
  const requestHash = idempotencyKey === undefined ? "" : createHash("sha256").update(JSON.stringify(body)).digest("hex");
  if (idempotencyKey !== undefined) {
    const original = await findIdempotentTransaction(userId, idempotencyKey, requestHash);
    if (original) return original;
  }

  const { timeZone: requestTimeZone, ...transaction } = body;
  const { input, sharedExpense, currencyFields, appliedAmounts } = await prepareTransactionInput(userId, transaction);
  const date = resolveDateInput(
    input.date,
    isBareDate(input.date) ? await resolveEffectiveTimeZone(userId, requestTimeZone, tx) : "UTC"
  );

  const write = async (tx: Prisma.TransactionClient) => {
    const createdTransaction = await tx.transaction.create({
      data: {
        ...input,
        ...currencyFields,
        ...appliedAmounts,
        userId,
        date
      },
      include: {
        account: true,
        transferToAccount: true,
        category: true,
        expenseOffsetCategory: true
      }
    });

    if (sharedExpense) {
      await createSharedExpenseForTransaction(tx, userId, createdTransaction, {
        ...sharedExpense,
        status: "open"
      });
    }

    if (idempotencyKey !== undefined) {
      await tx.transactionIdempotencyKey.create({
        data: { userId, key: idempotencyKey, requestHash, transactionId: createdTransaction.id }
      });
    }

    return tx.transaction.findUniqueOrThrow({
      where: { id: createdTransaction.id },
      include: createdTransactionInclude
    });
  };

  if (tx) return write(tx);
  try {
    return await prisma.$transaction(write);
  } catch (error) {
    // A concurrent create with the same key committed first and this one rolled back: answer with the winner.
    if (idempotencyKey !== undefined && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const original = await findIdempotentTransaction(userId, idempotencyKey, requestHash);
      if (original) return original;
    }
    throw error;
  }
}
