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
 * `currency` (or was, when deleted: `deletedAccountCurrency`), else the original `amount`, to be converted from `executionCurrency`.
 */
export function chargedAmount(
  row: {
    amount: Prisma.Decimal;
    executionCurrency: string;
    accountAmount?: Prisma.Decimal | null;
    account?: { currency?: string } | null;
    /** Required so that a caller that forgets to select it fails typecheck. */
    deletedAccountCurrency: string | null;
  },
  currency: string
) {
  const appliedCurrency = row.account?.currency ?? row.deletedAccountCurrency;
  return row.executionCurrency !== currency && appliedCurrency === currency && row.accountAmount != null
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
      by: [...by, "executionCurrency", key, "deletedAccountCurrency"],
      where: filter,
      _sum: Object.fromEntries(sums.map((field) => [field, true]))
    } as never)) as unknown as Row<K>[];

  let rows = await group(where, ["amount", amount]);
  const foreign = rows.filter(
    (row) => row.executionCurrency !== currency && (row[key] || row.deletedAccountCurrency === currency)
  );
  if (foreign.length > 0) {
    const accounts = await prisma.account.findMany({
      where: { ...(userId ? { userId } : {}), id: { in: foreign.flatMap((row) => (row[key] ? [row[key] as string] : [])) }, currency },
      select: { id: true }
    });
    const ids = accounts.map((account) => account.id);
    const applied = foreign.filter((row) => (row[key] ? ids.includes(row[key] as string) : true));
    if (applied.length > 0) {
      // The applied sum skips rows without an applied amount; those are still converted from their own currency.
      const unapplied = await group(
        {
          AND: [
            where,
            { OR: [{ [key]: { in: ids } }, { [key]: null, deletedAccountCurrency: currency }] },
            { [amount]: null, executionCurrency: { not: currency } }
          ]
        },
        ["amount"]
      );
      rows = [
        ...rows.map((row) =>
          applied.includes(row) ? { ...row, executionCurrency: currency, _sum: { amount: row._sum[amount] ?? null } } : row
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

/**
 * Whether income or expense under `where` lost the currency of its applied amount: its account was deleted before that
 * currency was stored. Only an applied amount that differs from `amount` proves it was in another currency. A row entered
 * in `currency` counts its exact `amount` in a figure of that currency, so it loses nothing there.
 */
export async function hasUnknownAccountCurrency(where: Prisma.TransactionWhereInput, currency: string) {
  const row = await prisma.transaction.findFirst({
    where: {
      AND: [
        where,
        {
          type: { in: ["income", "expense"] },
          accountId: null,
          deletedAccountCurrency: null,
          executionCurrency: { not: currency },
          accountAmount: { not: { equals: prisma.transaction.fields.amount } }
        }
      ]
    },
    select: { id: true }
  });
  return Boolean(row);
}
