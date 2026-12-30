import type { Prisma } from "@prisma/client";
import type { OpeningBalanceChange } from "@flowledger/shared";

export type { OpeningBalanceChange };

/** Per account id, the imported transactions its bank balance already contains; `delta` is their effect on that account. */
export type ContainedDeltas = Map<string, { transactionId: string; delta: Prisma.Decimal }[]>;

/** Why an `initialBalance` changed. */
export type OpeningBalanceReason = OpeningBalanceChange["reason"];
