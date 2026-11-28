import { Prisma } from "@prisma/client";
import { conflict } from "./httpError.js";

/** Maps a Serializable-transaction failure (P2034) to a 409 and returns any other error unchanged, for `throw mapSerializationConflict(error, message)`; `message` is the 409 text. */
export function mapSerializationConflict(
  error: unknown,
  message: string
) {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
    return conflict(message);
  }
  return error;
}
