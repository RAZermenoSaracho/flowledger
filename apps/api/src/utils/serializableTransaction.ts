import { Prisma } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { conflict } from "./httpError.js";

/** Postgres aborts a Serializable race or a lock cycle with P2034 or a raw 40P01 deadlock; both are safe to retry. */
function isRetryableConflict(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code === "P2034";
  return error instanceof Prisma.PrismaClientUnknownRequestError && error.message.includes("40P01");
}

/** Attempts an opted-in call makes; a conflict that survives all of them is persistent contention and surfaces as a 409. */
export const SERIALIZABLE_MAX_ATTEMPTS = 3;

const RETRY_BASE_DELAY_MS = 30;

/**
 * Runs `fn` in a Serializable transaction so a guard and its write cannot interleave with a concurrent writer.
 * A serialization failure (P2034) or deadlock answers 409 with `conflictMessage` asking the caller to retry; other errors pass through.
 * With `{ retry: true }` the rolled-back `fn` is re-run up to `SERIALIZABLE_MAX_ATTEMPTS` times first, after a short randomized
 * pause that grows with each attempt. Opt in only when `fn`
 * touches the database solely through `tx` and re-reads everything it validates there; a callback that checks values read
 * before the transaction would re-run against stale data and pass a guard it should fail.
 */
export async function runSerializable<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  conflictMessage: string,
  options: { retry?: boolean; timeout?: number } = {}
): Promise<T> {
  const attempts = options.retry ? SERIALIZABLE_MAX_ATTEMPTS : 1;
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        ...(options.timeout ? { timeout: options.timeout } : {})
      });
    } catch (error) {
      if (!isRetryableConflict(error)) throw error;
      if (attempt >= attempts) throw conflict(conflictMessage);
      // Postgres already counts a transaction as committed for conflict checks while its commit is still being flushed
      // and new snapshots cannot see it, so an immediate re-run loses to the same winner again.
      await new Promise((resolve) => setTimeout(resolve, RETRY_BASE_DELAY_MS * 4 ** (attempt - 1) * (1 + Math.random())));
    }
  }
}
