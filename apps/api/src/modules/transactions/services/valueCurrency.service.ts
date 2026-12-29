import { Prisma } from "@prisma/client";
import type { WhereInput } from "datasieve";
import { prisma } from "../../../db/prisma.js";
import type { Sieve } from "../../../db/sieve.types.js";
import { badRequest } from "../../../utils/httpError.js";
import { createDisplayConverter } from "../../currencies/utils/displayConverter.js";
import { getDisplayRate } from "../../currencies/services/read.service.js";
import type { TransactionRecord, TransactionsQueryInput } from "../types/transactions.types.js";

/** The currency values are compared and totalled in: the user's preferred one, else USD. */
export async function valueTargetCurrency(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { preferredCurrency: true } });
  return (user.preferredCurrency || "USD").toUpperCase();
}

/**
 * The `where` for a filter on the value, stated in {@link valueTargetCurrency}: one branch per stored currency with the bound
 * converted into it, and per original currency for values of unknown currency (compared by their original amount). Currencies
 * without a rate match nothing, like records without a value. `isNull`/`isNotNull` pass through.
 */
export async function valueCondition(
  userId: string,
  node: { field: string; op: string; value?: unknown }
): Promise<WhereInput<TransactionRecord>> {
  if (node.op === "isNull" || node.op === "isNotNull") return node as WhereInput<TransactionRecord>;

  const [target, held] = await Promise.all([
    valueTargetCurrency(userId),
    prisma.transaction.findMany({
      where: { userId, amountInPreferredCurrency: { not: null } },
      select: { valueCurrency: true, executionCurrency: true },
      distinct: ["valueCurrency", "executionCurrency"]
    })
  ]);
  const branches = new Map<string, { currency: string; known: boolean }>();
  for (const row of held) {
    const currency = row.valueCurrency ?? row.executionCurrency;
    branches.set(`${row.valueCurrency !== null}:${currency}`, { currency, known: row.valueCurrency !== null });
  }

  const or: WhereInput<TransactionRecord>[] = [];
  for (const { currency, known } of branches.values()) {
    const found = currency === target ? { rate: 1 } : await getDisplayRate(currency, target);
    if (!found) continue;
    const convert = (bound: unknown) =>
      Number.isFinite(Number(bound)) ? new Prisma.Decimal(Number(bound)).div(found.rate).toNumber() : bound;
    const value = Array.isArray(node.value) ? node.value.map(convert) : convert(node.value);
    or.push({
      and: known
        ? [
            { field: "valueCurrency", op: "=", value: currency },
            { field: "amountInPreferredCurrency", op: node.op, value }
          ]
        : [
            { field: "valueCurrency", op: "isNull" },
            { field: "amountInPreferredCurrency", op: "isNotNull" },
            { field: "executionCurrency", op: "=", value: currency },
            { field: "amount", op: node.op, value }
          ]
    } as WhereInput<TransactionRecord>);
  }
  return or.length ? { or } : { field: "id", op: "in", value: [] };
}

/**
 * A transaction page sorted by value across currencies, which the database cannot do: every match is converted to
 * {@link valueTargetCurrency} and sorted here, then only the page is loaded. Records without a value or a rate sort last.
 * ponytail: loads every matching row; store a converted column if that ever gets slow.
 */
export async function listByValue(
  userId: string,
  query: {
    where: WhereInput<TransactionRecord>;
    direction?: "asc" | "desc";
    pagination: TransactionsQueryInput["pagination"];
  },
  pages: Sieve,
  rows: Sieve
) {
  const pagination = query.pagination!;
  if (pagination.kind === "cursor") throw badRequest("Cursor pagination isn't supported when sorting by value");
  const offset = pagination.kind === "offset" ? (pagination.page - 1) * pagination.pageSize : pagination.offset;
  const size = pagination.kind === "offset" ? pagination.pageSize : pagination.limit;

  const converter = createDisplayConverter(await valueTargetCurrency(userId));
  const matches = (await rows.query<TransactionRecord>({ where: query.where })).data as unknown as {
    id: string;
    amount: Prisma.Decimal;
    executionCurrency: string;
    amountInPreferredCurrency: Prisma.Decimal | null;
    valueCurrency: string | null;
  }[];
  const keyed: { id: string; value: Prisma.Decimal | null }[] = [];
  for (const row of matches) {
    const stored = row.amountInPreferredCurrency;
    const value =
      stored === null
        ? null
        : (await converter.convert(new Prisma.Decimal(row.valueCurrency ? stored : row.amount), row.valueCurrency ?? row.executionCurrency)).value;
    keyed.push({ id: row.id, value });
  }
  const sign = query.direction === "desc" ? -1 : 1;
  keyed.sort((a, b) => {
    if (a.value === null || b.value === null) return Number(a.value === null) - Number(b.value === null);
    return sign * (a.value.comparedTo(b.value) || a.id.localeCompare(b.id));
  });

  const ids = keyed.slice(offset, offset + size).map((row) => row.id);
  const page = await pages.query<TransactionRecord>({ where: { and: [query.where, { field: "id", op: "in", value: ids }] } });
  const byId = new Map(page.data.map((row) => [(row as { id: string }).id, row]));
  return {
    data: ids.flatMap((id) => byId.get(id) ?? []),
    meta: {
      ...page.meta,
      total: keyed.length,
      page: pagination.kind === "offset" ? pagination.page : null,
      pageSize: pagination.kind === "offset" ? pagination.pageSize : null,
      pageCount: pagination.kind === "offset" ? Math.ceil(keyed.length / size) : null
    }
  };
}
