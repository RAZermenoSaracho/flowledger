import {
  HOLDING_ACCOUNT_TYPES,
  type AssetAllocationQuery,
  type AssetAllocationReport,
  type Holding,
  type HoldingKind
} from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { valueAccountHoldings } from "../../accounts/services/holdings.read.service.js";
import { getExchangeRate } from "../../currencies/services/read.service.js";
import { valueInCurrency } from "../../currencies/utils/valuation.js";
import { resolveReportCurrency } from "./read.service.js";

/**
 * Value of the user's holdings per asset kind over non-archived accounts, in the requested or preferred currency.
 * Exact values are summed per account currency and kind and converted once. Holdings without a price or rate, and
 * accounts whose currency cannot be converted, are named in `excluded` and make the report partial. Holdings valued
 * from an outdated stored quote are counted and named in `stale`. `oldestPriceAt` dates the oldest price in the total.
 */
export async function getAssetAllocationReport(
  userId: string,
  query: AssetAllocationQuery
): Promise<AssetAllocationReport> {
  const currency = await resolveReportCurrency(userId, query);
  const accounts = await prisma.account.findMany({
    where: { userId, isArchived: false, type: { in: [...HOLDING_ACCOUNT_TYPES] } },
    select: { id: true, name: true, type: true, currency: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }]
  });
  const exactValues: { holding: Holding; exact: Prisma.Decimal }[] = [];
  const valued = await valueAccountHoldings(userId, accounts, (holding, exact) =>
    exactValues.push({ holding, exact })
  );

  const rates = new Map<string, number | null>([[currency, 1]]);
  for (const account of accounts) {
    if (rates.has(account.currency)) continue;
    rates.set(account.currency, await getExchangeRate(account.currency, currency).catch(() => null));
  }

  const excluded: string[] = [];
  const stale: string[] = [];
  const accountsWithoutHoldings: string[] = [];
  const priceDates: string[] = [];
  const currencyById = new Map<string, string>();
  for (const account of accounts) {
    const { holdings } = valued.get(account.id)!;
    if (holdings.length === 0) accountsWithoutHoldings.push(account.name);
    else if (rates.get(account.currency) === null) excluded.push(account.name);
    else {
      currencyById.set(account.id, account.currency);
      for (const holding of holdings) {
        const label = `${account.name} · ${holding.code ?? holding.name}`;
        if (holding.valuation.value === null) excluded.push(label);
        else if (holding.valuation.source === "market" && holding.marketQuote?.stale) stale.push(label);
        if (holding.valuation.value !== null && holding.valuation.valuedAt) priceDates.push(holding.valuation.valuedAt);
      }
    }
  }

  const sums = new Map<string, { from: string; kind: HoldingKind; sum: Prisma.Decimal }>();
  for (const { holding, exact } of exactValues) {
    const from = currencyById.get(holding.accountId);
    if (!from) continue;
    const key = `${from}:${holding.kind}`;
    sums.set(key, { from, kind: holding.kind, sum: exact.plus(sums.get(key)?.sum ?? 0) });
  }
  const byKind = new Map<HoldingKind, Prisma.Decimal>();
  for (const { from, kind, sum } of sums.values()) {
    byKind.set(kind, valueInCurrency(sum, rates.get(from)!, currency).plus(byKind.get(kind) ?? 0));
  }
  const total = Prisma.Decimal.sum(0, ...byKind.values());

  return {
    currency,
    total: total.toNumber(),
    partial: excluded.length > 0,
    rows: [...byKind]
      .sort(([, a], [, b]) => b.comparedTo(a))
      .map(([kind, value]) => ({
        kind,
        value: value.toNumber(),
        percent: total.isZero() ? 0 : value.div(total).times(100).toDecimalPlaces(1).toNumber()
      })),
    excluded,
    stale,
    accountsWithoutHoldings,
    oldestPriceAt: priceDates.sort()[0] ?? null
  };
}
