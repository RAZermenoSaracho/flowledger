import { Prisma, PrismaClient } from "@prisma/client";

// decimal.js defaults to 20 significant digits, which silently rounds a 20-integer-digit + 18-decimal
// sum (columns are Decimal(38,18)); 50 keeps arithmetic on those values exact.
Prisma.Decimal.set({ precision: 50, rounding: Prisma.Decimal.ROUND_HALF_UP });

/**
 * Shared Prisma client instance; import this everywhere instead of constructing a new one. A share's category is
 * private to its participant, so no query returns it unless it names it in a `select`.
 */
// Typed as the plain client: the omit option changes the generated types, which would no longer fit `Prisma.TransactionClient`.
export const prisma = new PrismaClient({ omit: { sharedExpenseParticipant: { categoryId: true } } }) as unknown as PrismaClient;
