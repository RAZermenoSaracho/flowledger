import { Prisma } from "@prisma/client";
import type { WhereInput } from "datasieve";
import { prisma } from "../../../db/prisma.js";
import type { Sieve } from "../../../db/sieve.types.js";
import { boundPaginatedQuery } from "../../../db/sieve.js";
import { badRequest } from "../../../utils/httpError.js";
import { createDisplayConverter } from "../../currencies/utils/displayConverter.js";
import { getDisplayRate } from "../../currencies/services/read.service.js";
import type { TransactionRecord, TransactionsQueryInput } from "../types/transactions.types.js";
import { MAX_TRANSACTION_PAGE_SIZE } from "../utils/boundedPagination.js";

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
    prisma.transaction.groupBy({
      by: ["valueCurrency", "executionCurrency"],
      where: { userId, amountInPreferredCurrency: { not: null } }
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
            // Without this an unknown-currency row makes the branch NULL, and a `not` around the filter drops it.
            { field: "valueCurrency", op: "isNotNull" },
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
  if (!or.length) return { field: "id", op: "in", value: [] };
  // Stays NULL for records without a value, so a `not` around the filter still leaves them out.
  or.push({
    and: [
      { field: "amountInPreferredCurrency", op: "isNull" },
      { field: "amountInPreferredCurrency", op: node.op, value: node.value }
    ]
  } as WhereInput<TransactionRecord>);
  return { or };
}

type SortKey = { field: string; direction?: "asc" | "desc" };
type ValueRow = {
  id: string;
  amount: Prisma.Decimal;
  executionCurrency: string;
  amountInPreferredCurrency: Prisma.Decimal | null;
  valueCurrency: string | null;
};

const VALUE_FIELD = "amountInPreferredCurrency";

/**
 * A transaction page whose sort includes the value, which the database cannot order across currencies. The database orders by the
 * other keys; rows that tie on the keys before the value are then reordered by their value in {@link valueTargetCurrency}, records
 * without a value or a rate last. Sort and pagination are validated and capped like any other list.
 * ponytail: loads every matching row; store a converted column if that ever gets slow.
 */
export async function listByValue(
  userId: string,
  query: { where: WhereInput<TransactionRecord>; sort?: unknown; pagination: TransactionsQueryInput["pagination"] },
  list: Sieve
) {
  const { sort, pagination } = boundPaginatedQuery(
    { sort: query.sort, pagination: query.pagination },
    MAX_TRANSACTION_PAGE_SIZE
  ) as { sort: SortKey[]; pagination: NonNullable<TransactionsQueryInput["pagination"]> };
  if (pagination.kind === "cursor") throw badRequest("Cursor pagination isn't supported when sorting by value");
  const offset = pagination.kind === "offset" ? (pagination.page - 1) * pagination.pageSize : pagination.offset;
  const size = pagination.kind === "offset" ? pagination.pageSize : pagination.limit;

  const at = sort.findIndex((key) => key.field === VALUE_FIELD);
  const before = sort.slice(0, at).map((key) => key.field.split("."));
  const converter = createDisplayConverter(await valueTargetCurrency(userId));
  const matches = await list.query<TransactionRecord>({
    where: query.where,
    sort: sort.filter((key) => key.field !== VALUE_FIELD)
  });

  let group = 0;
  let previous: string | undefined;
  const keyed: { row: unknown; group: number; value: Prisma.Decimal | null }[] = [];
  for (const row of matches.data as unknown as ValueRow[]) {
    const tie = JSON.stringify(
      before.map((path) => path.reduce<unknown>((node, part) => (node as Record<string, unknown> | null)?.[part], row))
    );
    if (previous !== undefined && tie !== previous) group += 1;
    previous = tie;
    const stored = row.amountInPreferredCurrency;
    const value =
      stored === null
        ? null
        : (await converter.convert(new Prisma.Decimal(row.valueCurrency ? stored : row.amount), row.valueCurrency ?? row.executionCurrency)).value;
    keyed.push({ row, group, value });
  }
  const sign = sort[at]!.direction === "desc" ? -1 : 1;
  // A stable sort: rows with the same value keep the database's order by the later keys.
  keyed.sort((a, b) => {
    if (a.group !== b.group) return a.group - b.group;
    if (a.value === null || b.value === null) return Number(a.value === null) - Number(b.value === null);
    return sign * a.value.comparedTo(b.value);
  });

  const page = pagination.kind === "offset" ? pagination : null;
  return {
    data: keyed.slice(offset, offset + size).map((entry) => entry.row as TransactionRecord),
    meta: {
      ...matches.meta,
      total: keyed.length,
      page: page?.page ?? null,
      pageSize: page?.pageSize ?? null,
      pageCount: page ? Math.ceil(keyed.length / size) : null
    }
  };
}
