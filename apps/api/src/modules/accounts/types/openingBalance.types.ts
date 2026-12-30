import type { Prisma } from "@prisma/client";
import type { OpeningBalanceChange } from "@flowledger/shared";

export type { OpeningBalanceChange };

/** One imported transaction the account's bank balance already contains; `delta` is its effect on that account. */
export type HistoricalImport = { transactionId: string; importedAt: Date; delta: Prisma.Decimal };

/** Why a stored `initialBalance` changed. */
export type OpeningBalanceReason = "bank_link" | "manual_edit";
