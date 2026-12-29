import { Prisma, type Transaction } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";

/** Which account of a transaction an amount was applied to: the source, or a transfer's destination. */
const SIDES = {
  source: { key: "accountId", amount: "accountAmount" },
  destination: { key: "transferToAccountId", amount: "destinationAmount" }
} as const;

type ChargedSum<K extends keyof Transaction> = Pick<Transaction, K> & {
  executionCurrency: string;
  _sum: { amount: Prisma.Decimal | null };
};

/**
 * The amount a figure in `currency` counts for one row: the exact amount applied to the account when the account is in
 * `currency`, else the original `amount`, to be converted from `executionCurrency`.
 */
export function chargedAmount(
  row: {
    amount: Prisma.Decimal;
    executionCurrency: string;
    accountAmount?: Prisma.Decimal | null;
    account?: { currency?: string } | null;
  },
  currency: string
) {
  return row.executionCurrency !== currency && row.account?.currency === currency && row.accountAmount != null
    ? { amount: row.accountAmount, from: currency }
    : { amount: row.amount, from: row.executionCurrency };
}

/**
 * {@link chargedAmount} for sums: `groupBy` over `where` per `by` and currency, where the rows applied to an account in
 * `currency` come back in `currency` with their applied total. `side` picks the account that counts.
 */
export async function chargedSums<K extends "type" | "categoryId" | "expenseOffsetCategoryId" | "creditCardKind" = never>(
  by: K[],
  where: Prisma.TransactionWhereInput,
  currency: string,
  side: keyof typeof SIDES = "source"
): Promise<ChargedSum<K>[]> {
  const { key, amount } = SIDES[side];
  // Prisma cannot type a `by` list built at run time.
  const rows = (await prisma.transaction.groupBy({
    by: [...by, "executionCurrency", key],
    where,
    _sum: { amount: true, [amount]: true }
  } as never)) as unknown as (ChargedSum<K> & Record<string, unknown> & { _sum: Record<string, Prisma.Decimal | null> })[];

  const foreign = rows.filter((row) => row.executionCurrency !== currency && row[key]);
  if (foreign.length === 0) return rows;
  const accounts = await prisma.account.findMany({
    where: { id: { in: foreign.map((row) => row[key] as string) }, currency },
    select: { id: true }
  });
  const inCurrency = new Set(accounts.map((account) => account.id));
  return rows.map((row) =>
    foreign.includes(row) && inCurrency.has(row[key] as string)
      ? { ...row, executionCurrency: currency, _sum: { amount: row._sum[amount] ?? null } }
      : row
  );
}
