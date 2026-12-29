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

type Row<K extends keyof Transaction> = ChargedSum<K> & Record<string, unknown> & { _sum: Record<string, Prisma.Decimal | null> };

/**
 * {@link chargedAmount} for sums: `groupBy` over `where` per `by` and currency, one row per group and currency (so each
 * is converted and rounded once). Rows applied to an account of `userId` held in `currency` are counted at their applied
 * amount under `currency`; those without one keep their execution currency. `side` picks the account that counts.
 * `userId: null` accepts any owner's account, for a Group total over every member's rows that `where` already scopes.
 */
export async function chargedSums<K extends "type" | "categoryId" | "expenseOffsetCategoryId" | "creditCardKind" = never>(
  userId: string | null,
  by: K[],
  where: Prisma.TransactionWhereInput,
  currency: string,
  side: keyof typeof SIDES = "source"
): Promise<ChargedSum<K>[]> {
  const { key, amount } = SIDES[side];
  // Prisma cannot type a `by` list built at run time.
  const group = async (filter: Prisma.TransactionWhereInput, sums: string[]) =>
    (await prisma.transaction.groupBy({
      by: [...by, "executionCurrency", key],
      where: filter,
      _sum: Object.fromEntries(sums.map((field) => [field, true]))
    } as never)) as unknown as Row<K>[];

  let rows = await group(where, ["amount", amount]);
  const foreign = rows.filter((row) => row.executionCurrency !== currency && row[key]);
  if (foreign.length > 0) {
    const accounts = await prisma.account.findMany({
      where: { ...(userId ? { userId } : {}), id: { in: foreign.map((row) => row[key] as string) }, currency },
      select: { id: true }
    });
    const ids = accounts.map((account) => account.id);
    if (ids.length > 0) {
      // The applied sum skips rows without an applied amount; those are still converted from their own currency.
      const unapplied = await group(
        { AND: [where, { [key]: { in: ids }, [amount]: null, executionCurrency: { not: currency } }] },
        ["amount"]
      );
      rows = [
        ...rows.map((row) =>
          foreign.includes(row) && ids.includes(row[key] as string)
            ? { ...row, executionCurrency: currency, _sum: { amount: row._sum[amount] ?? null } }
            : row
        ),
        ...unapplied
      ];
    }
  }

  const merged = new Map<string, ChargedSum<K>>();
  for (const row of rows) {
    const groupKey = JSON.stringify([...by.map((field) => row[field]), row.executionCurrency]);
    const previous = merged.get(groupKey)?._sum.amount ?? new Prisma.Decimal(0);
    merged.set(groupKey, { ...row, _sum: { amount: previous.plus(row._sum.amount ?? 0) } });
  }
  return [...merged.values()];
}
