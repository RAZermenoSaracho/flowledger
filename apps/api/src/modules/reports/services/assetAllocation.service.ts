import {
  HOLDING_ACCOUNT_TYPES,
  type AssetAllocationQuery,
  type AssetAllocationReport,
  type Holding,
  type HoldingKind
} from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { valueAccountHoldings, withCashBalances } from "../../accounts/services/holdings.read.service.js";
import { createDisplayConverter } from "../../currencies/utils/displayConverter.js";
import { valueInCurrency } from "../../currencies/utils/valuation.js";
import { resolveReportCurrency } from "./read.service.js";

/**
 * Value of the cash and holdings of non-archived investment and crypto accounts per asset kind, in the requested or
 * preferred currency. Positive account cash counts under `fiat`; an account with negative cash is named in
 * `negativeCash`, that cash is left out of the rows and the report is partial.
 * Exact values are summed per account currency and kind and converted once. Holdings without a price or rate, and
 * accounts whose currency cannot be converted, are named in `excluded` and make the report partial. Holdings valued
 * from an outdated quote, and accounts converted with an outdated rate, are counted and named in `stale` with the time
 * of that price. `oldestPriceAt` dates the oldest holding price in the total.
 */
export async function getAssetAllocationReport(
  userId: string,
  query: AssetAllocationQuery
): Promise<AssetAllocationReport> {
  const currency = await resolveReportCurrency(userId, query);
  const accounts = await prisma.account.findMany({
    where: { userId, isArchived: false, type: { in: [...HOLDING_ACCOUNT_TYPES] } },
    select: { id: true, name: true, type: true, currency: true, initialBalance: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }]
  }).then((rows) => withCashBalances(userId, rows));
  const exactValues: { holding: Holding; exact: Prisma.Decimal }[] = [];
  const valued = await valueAccountHoldings(userId, accounts, (holding, exact) =>
    exactValues.push({ holding, exact })
  );

  const excluded: string[] = [];
  const stale: AssetAllocationReport["stale"] = [];
  const accountsWithoutHoldings: string[] = [];
  const negativeCash: string[] = [];
  const priceDates: string[] = [];
  const sums = new Map<string, { from: string; kind: HoldingKind; sum: Prisma.Decimal }>();
  const currencyById = new Map(accounts.map((account) => [account.id, account.currency]));
  for (const { holding, exact } of exactValues) {
    const from = currencyById.get(holding.accountId)!;
    const key = `${from}:${holding.kind}`;
    sums.set(key, { from, kind: holding.kind, sum: exact.plus(sums.get(key)?.sum ?? 0) });
  }

  for (const { currency: from, currentBalance } of accounts) {
    if (!currentBalance.greaterThan(0)) continue;
    const key = `${from}:fiat`;
    sums.set(key, { from, kind: "fiat", sum: currentBalance.plus(sums.get(key)?.sum ?? 0) });
  }

  const converter = createDisplayConverter(currency);
  const byKind = new Map<HoldingKind, Prisma.Decimal>();
  const unconvertible = new Set<string>();
  const outdatedRates = new Map<string, string | null>();
  for (const { from, kind, sum } of sums.values()) {
    const { value, status, asOf } = await converter.convert(sum, from);
    if (value === null) unconvertible.add(from);
    else {
      // The converter returns same-currency amounts unrounded.
      byKind.set(kind, valueInCurrency(value, 1, currency).plus(byKind.get(kind) ?? 0));
      if (status === "outdated") outdatedRates.set(from, asOf ?? null);
    }
  }

  for (const account of accounts) {
    const { holdings } = valued.get(account.id)!;
    const cash = account.currentBalance;
    if (cash.lessThan(0)) negativeCash.push(account.name);
    if (holdings.length === 0 && cash.isZero()) accountsWithoutHoldings.push(account.name);
    else if (holdings.length === 0 && cash.lessThan(0)) continue;
    else if (unconvertible.has(account.currency)) excluded.push(account.name);
    else {
      if (outdatedRates.has(account.currency)) stale.push({ name: account.name, asOf: outdatedRates.get(account.currency)! });
      for (const holding of holdings) {
        const label = `${account.name} · ${holding.code ?? holding.name}`;
        const { value, source, valuedAt, outdatedRateAsOf } = holding.valuation;
        const outdated = [outdatedRateAsOf, source === "market" && holding.marketQuote?.stale ? valuedAt : null]
          .filter((time) => time != null)
          .sort();
        if (value === null) excluded.push(label);
        else if (outdated.length) stale.push({ name: label, asOf: outdated[0]! });
        if (value !== null && valuedAt) priceDates.push(valuedAt);
      }
    }
  }
  const total = Prisma.Decimal.sum(0, ...byKind.values());

  return {
    currency,
    total: total.toNumber(),
    partial: excluded.length > 0 || negativeCash.length > 0,
    rows: [...byKind]
      .sort(([, a], [, b]) => b.comparedTo(a))
      .map(([kind, value]) => ({
        kind,
        value: value.toNumber(),
        percent: total.isZero() ? 0 : value.div(total).times(100).toDecimalPlaces(1).toNumber()
      })),
    excluded,
    negativeCash,
    stale,
    accountsWithoutHoldings,
    oldestPriceAt: priceDates.sort()[0] ?? null
  };
}
