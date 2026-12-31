import {
  HOLDING_ACCOUNT_TYPES,
  currencyFractionDigits,
  type AccountHoldings,
  type HoldingValuation,
  type Holding,
  type SecurityMarketQuote,
  type SecurityQuoteFailureReason
} from "@flowledger/shared";
import { Prisma, type SecurityQuote } from "@prisma/client";
import { env } from "../../../config/env.js";
import { prisma } from "../../../db/prisma.js";
import { notFound } from "../../../utils/httpError.js";
import { getCryptoUsdtQuote } from "../../currencies/providers/binance/services/quote.service.js";
import { isTickerStale } from "../../currencies/providers/binance/utils/isTickerStale.js";
import { getDisplayRate, getExchangeRate } from "../../currencies/services/read.service.js";
import { isQuoteStale } from "../../currencies/providers/twelveData/utils/isQuoteStale.js";
import type { AccountForHoldings, HoldingQuote } from "../types/holdings.types.js";
import { valueHoldings } from "../utils/holdingValuation.js";
import { withAccountBalances } from "../../transactions/utils/transactionCalculations.js";

async function marketQuote(code: string): Promise<HoldingQuote> {
  try {
    const quote = await getCryptoUsdtQuote(code);
    return quote ? { price: quote.price, currency: "USDT", fetchedAt: quote.fetchedAt } : { unsupported: true };
  } catch {
    return { unavailable: true };
  }
}

const listingKey = (symbol: string, exchange: string) => `${symbol}:${exchange}`;

/** The shared quote row of a listing as the holding's `marketQuote`; an empty quote when the listing has not been fetched yet. */
function toMarketQuote(row: SecurityQuote | undefined): SecurityMarketQuote {
  return {
    provider: "twelve_data",
    price: row?.price?.toFixed() ?? null,
    currency: row?.currency ?? null,
    quotedAt: row?.quotedAt?.toISOString() ?? null,
    checkedAt: row?.checkedAt?.toISOString() ?? null,
    stale: row ? isQuoteStale(row, env.SECURITIES_QUOTE_REFRESH_MINUTES) : false,
    failureReason: (row?.failureReason as SecurityQuoteFailureReason | null | undefined) ?? null
  };
}

/** The Binance price behind a crypto holding's valuation as its `marketQuote`; `null` without one (manual, missing or the USDT identity). */
function toCryptoQuote({ source, unitPrice, valuedAt }: HoldingValuation): SecurityMarketQuote | null {
  if (source !== "market" || !valuedAt) return null;
  const stale = isTickerStale(new Date(valuedAt));
  return {
    provider: "binance",
    price: unitPrice,
    currency: "USDT",
    quotedAt: valuedAt,
    checkedAt: valuedAt,
    stale,
    failureReason: stale ? "unavailable" : null
  };
}

/** Attaches each account's cash (its `currentBalance`), reading only the user's transactions that touch these accounts. */
export async function withCashBalances<T extends { id: string; initialBalance: Prisma.Decimal }>(userId: string, accounts: T[]) {
  if (accounts.length === 0) return withAccountBalances(accounts, []);
  const ids = accounts.map((account) => account.id);
  const transactions = await prisma.transaction.findMany({
    where: { userId, OR: [{ accountId: { in: ids } }, { transferToAccountId: { in: ids } }] },
    select: { accountId: true, transferToAccountId: true, type: true, accountAmount: true, destinationAmount: true }
  });
  return withAccountBalances(accounts, transactions);
}

/**
 * Values the holdings of every given account (one `holding.findMany` scoped by `userId`) and returns the full
 * holdings response for every investment or crypto account, including empty accounts.
 * The aggregate `value` is the account's cash (`currentBalance`) plus its holdings, summed exactly and rounded once.
 * This is the single valuation used by the account endpoints, goals, net worth and the asset allocation report.
 * `onExact` receives each valued holding's unrounded value in its account currency; unvalued holdings are skipped.
 */
export async function valueAccountHoldings(
  userId: string,
  accounts: AccountForHoldings[],
  onExact?: (holding: Holding, exact: Prisma.Decimal) => void
): Promise<Map<string, AccountHoldings>> {
  const result = new Map<string, AccountHoldings>();
  accounts = accounts.filter((account) => (HOLDING_ACCOUNT_TYPES as readonly string[]).includes(account.type));
  if (accounts.length === 0) return result;

  const rows = await prisma.holding.findMany({
    where: { userId, accountId: { in: accounts.map((account) => account.id) } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }]
  });

  const linked = rows.filter((row) => row.exchange && row.code);
  const quoteRows = linked.length
    ? await prisma.securityQuote.findMany({
        where: { OR: linked.map((row) => ({ symbol: row.code!, exchange: row.exchange! })) }
      })
    : [];
  const quotesByListing = new Map(quoteRows.map((row) => [listingKey(row.symbol, row.exchange), row]));
  const securityQuote = async (holding: { code: string | null; exchange: string | null; quoteCurrency: string | null }): Promise<HoldingQuote> => {
    const row = quotesByListing.get(listingKey(holding.code!, holding.exchange!));
    if (!row?.price || !row.currency || row.currency !== holding.quoteCurrency) return { unavailable: true };
    return { price: row.price.toFixed(), currency: row.currency, fetchedAt: row.quotedAt };
  };

  const rates = new Map<string, Promise<number>>();
  // When the outdated rate that converts USDT into an account currency was fetched, per currency.
  const outdatedUsdtRates = new Map<string, string>();
  const usdtRate = async (from: string, to: string) => {
    const found = await getDisplayRate(from, to);
    if (!found) throw new Error(`no rate for ${from}`);
    if (found.stale && found.asOf) outdatedUsdtRates.set(to, found.asOf.toISOString());
    return found.rate;
  };
  const rate = (from: string, to: string) => {
    const key = `${from}>${to}`;
    let found = rates.get(key);
    if (!found) {
      // USDT is what crypto quotes come in, so an outdated conversion from it still values the holding, labelled.
      found = from === "USDT" ? usdtRate(from, to) : getExchangeRate(from, to);
      rates.set(key, found);
    }
    return found;
  };

  await Promise.all(
    accounts.map(async (account) => {
      const own = rows.filter((row) => row.accountId === account.id);

      const valued = await valueHoldings(own, account.currency, { quote: marketQuote, securityQuote, rate });
      const valuations = valued.valuations.map((valuation) => {
        const outdatedRateAsOf = valuation.priceCurrency === "USDT" ? outdatedUsdtRates.get(account.currency) : undefined;
        return outdatedRateAsOf && valuation.value !== null ? { ...valuation, outdatedRateAsOf } : valuation;
      });
      const holdings: Holding[] = own.map((row, index) => ({
        id: row.id,
        accountId: row.accountId,
        kind: row.kind,
        code: row.code,
        name: row.name,
        unit: row.unit,
        quantity: row.quantity.toFixed(),
        manualUnitPrice: row.manualUnitPrice?.toFixed() ?? null,
        manualPriceCurrency: row.manualPriceCurrency,
        manualPricedAt: row.manualPricedAt?.toISOString() ?? null,
        exchange: row.exchange,
        quoteCurrency: row.quoteCurrency,
        marketQuote:
          row.exchange && row.code
            ? toMarketQuote(quotesByListing.get(listingKey(row.code, row.exchange)))
            : row.kind === "crypto"
              ? toCryptoQuote(valuations[index]!)
              : null,
        valuation: valuations[index]!
      }));
      if (onExact) {
        valued.exact.forEach((exact, index) => exact && onExact(holdings[index]!, exact));
      }
      // When anything behind the total is not current: an outdated rate, or the outdated quote it is valued from.
      const outdatedTimes = holdings.flatMap(({ valuation, marketQuote }) =>
        valuation.value === null
          ? []
          : [valuation.outdatedRateAsOf, valuation.source === "market" && marketQuote?.stale ? valuation.valuedAt : null].filter(
              (time) => time != null
            )
      );
      result.set(account.id, {
        accountId: account.id,
        holdings,
        valuation: {
          currency: account.currency,
          cash: account.currentBalance.toFixed(currencyFractionDigits(account.currency)),
          value: Prisma.Decimal.sum(account.currentBalance, ...valued.exact.filter((exact) => exact !== null)).toFixed(
            currencyFractionDigits(account.currency)
          ),
          status: own.length === 0 ? "empty" : valued.missingCount > 0 ? "partial" : "complete",
          missingCount: valued.missingCount,
          holdingCount: own.length,
          outdatedAsOf: outdatedTimes.sort()[0] ?? null
        }
      });
    })
  );
  return result;
}

/** Returns one account's holdings with valuations and aggregate; 404 when the account is not the user's. An account with no holdings gets an empty list, worth its cash. A type that holds no holdings gets a zero aggregate. */
export async function getAccountHoldings(userId: string, accountId: string): Promise<AccountHoldings> {
  const account = await prisma.account.findFirst({
    where: { id: accountId, userId },
    select: { id: true, currency: true, type: true, initialBalance: true }
  });
  if (!account) throw notFound("Account");

  const valued = await valueAccountHoldings(userId, await withCashBalances(userId, [account]));
  return valued.get(account.id) ?? {
    accountId: account.id,
    holdings: [],
    valuation: {
      currency: account.currency,
      cash: (0).toFixed(currencyFractionDigits(account.currency)),
      value: (0).toFixed(currencyFractionDigits(account.currency)),
      status: "empty",
      missingCount: 0,
      holdingCount: 0,
      outdatedAsOf: null
    }
  };
}
