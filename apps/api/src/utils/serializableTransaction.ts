import { Prisma } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { conflict } from "./httpError.js";

/** Postgres aborts a Serializable race or a lock cycle with P2034 or a raw 40P01 deadlock; both are safe to retry. */
function isRetryableConflict(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code === "P2034";
  return error instanceof Prisma.PrismaClientUnknownRequestError && error.message.includes("40P01");
}

/** Attempts per call; a conflict that survives all of them is persistent contention and surfaces as a 409. */
export const SERIALIZABLE_MAX_ATTEMPTS = 3;

/**
 * Runs `fn` in a Serializable transaction so a guard and its write cannot interleave with a concurrent writer.
 * A serialization failure (P2034) or deadlock rolls the transaction back and re-runs `fn` up to
 * `SERIALIZABLE_MAX_ATTEMPTS` times, so `fn` must only touch the database through `tx`. If every attempt
 * conflicts, a 409 with `conflictMessage` asks the caller to retry; other errors pass through immediately.
 */
export async function runSerializable<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  conflictMessage: string
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (!isRetryableConflict(error)) throw error;
      if (attempt >= SERIALIZABLE_MAX_ATTEMPTS) throw conflict(conflictMessage);
    }
  }
}
