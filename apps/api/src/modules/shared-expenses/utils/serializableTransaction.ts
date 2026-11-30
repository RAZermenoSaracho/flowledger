import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { conflict } from "../../../utils/httpError.js";

/**
 * Runs `fn` in a Serializable transaction so a share guard and its write cannot interleave with a concurrent accept or
 * payment. A serialization failure (P2034) becomes a 409 asking the caller to retry; other errors pass through.
 */
export async function runSerializable<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  try {
    return await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      throw conflict("The shared expense changed at the same time. Please retry");
    }
    throw error;
  }
}
