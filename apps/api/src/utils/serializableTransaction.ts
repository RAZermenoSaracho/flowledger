import { Prisma } from "@prisma/client";
import { prisma } from "../db/prisma.js";
import { conflict } from "./httpError.js";

/** Postgres aborts a Serializable race or a lock cycle with P2034 or a raw 40P01 deadlock; both are safe to retry. */
function isRetryableConflict(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code === "P2034";
  return error instanceof Prisma.PrismaClientUnknownRequestError && error.message.includes("40P01");
}

/**
 * Runs `fn` in a Serializable transaction so a guard and its write cannot interleave with a concurrent writer.
 * A serialization failure (P2034) or deadlock becomes a 409 with `conflictMessage` asking the caller to retry; other errors pass through.
 */
export async function runSerializable<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  conflictMessage: string
): Promise<T> {
  try {
    return await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (isRetryableConflict(error)) {
      throw conflict(conflictMessage);
    }
    throw error;
  }
}
