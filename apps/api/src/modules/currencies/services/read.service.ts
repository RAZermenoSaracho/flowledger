import { getCryptoCurrencies } from "../providers/binance/services/read.service.js";
import { getCryptoUsdtQuote } from "../providers/binance/services/quote.service.js";
import { isTickerStale } from "../providers/binance/utils/isTickerStale.js";
import { PriceUnavailableError } from "../utils/priceUnavailableError.js";
import {
  getFiatCodeMatcher,
  getFiatCurrencies,
  getFiatExchangeRate,
  getFiatRateFetchedAt
} from "../providers/frankfurter/services/read.service.js";

/** Combines fiat and crypto currency lists, each and together sorted by code. A fiat code is listed once, as fiat. */
export async function listCurrencies() {
  const [fiatUnsorted, cryptoUnsorted, isFiat] = await Promise.all([
    getFiatCurrencies(),
    getCryptoCurrencies(),
    getFiatCodeMatcher()
  ]);
  const fiat = [...fiatUnsorted].sort((a, b) => a.code.localeCompare(b.code));
  const crypto = cryptoUnsorted
    .filter((currency) => !isFiat(currency.code))
    .sort((a, b) => a.code.localeCompare(b.code));

  return {
    currencies: [...fiat, ...crypto].sort((a, b) =>
      a.code.localeCompare(b.code)
    ),
    fiat,
    crypto
  };
}

type RateSide = { usd: number; outdated: boolean; asOf: Date | null };

// USD value of 1 unit of `code`, bridging crypto through Binance's USDT quote. `outdated` is set when the price is old.
async function usdValueOf(code: string, codeIsFiat: boolean): Promise<RateSide> {
  if (codeIsFiat) {
    if (code === "USD") return { usd: 1, outdated: false, asOf: null };
    const usd = await getFiatExchangeRate(code, "USD");
    return { usd, outdated: false, asOf: getFiatRateFetchedAt(code, "USD") };
  }
  if (code === "USDT") return { usd: 1, outdated: false, asOf: null };

  const quote = await getCryptoUsdtQuote(code).catch(() => null);
  if (!quote) throw new PriceUnavailableError(code);
  return { usd: quote.price, outdated: quote.fetchedAt !== null && isTickerStale(quote.fetchedAt), asOf: quote.fetchedAt };
}

async function lookupRate(from: string, to: string): Promise<{ rate: number; outdatedCode: string | null; asOf: Date | null }> {
  const fromCode = from.trim().toUpperCase();
  const toCode = to.trim().toUpperCase();
  if (fromCode === toCode) return { rate: 1, outdatedCode: null, asOf: null };

  const isFiat = await getFiatCodeMatcher();
  const fromIsFiat = isFiat(fromCode);
  const toIsFiat = isFiat(toCode);

  if (fromIsFiat && toIsFiat) {
    const rate = await getFiatExchangeRate(fromCode, toCode);
    return { rate, outdatedCode: null, asOf: getFiatRateFetchedAt(fromCode, toCode) };
  }

  const [perFrom, perTo] = await Promise.all([
    usdValueOf(fromCode, fromIsFiat),
    usdValueOf(toCode, toIsFiat)
  ]);
  const times = [perFrom.asOf, perTo.asOf].filter((time) => time !== null);

  return {
    rate: perFrom.usd / perTo.usd,
    outdatedCode: perFrom.outdated ? fromCode : perTo.outdated ? toCode : null,
    asOf: times.length ? new Date(Math.min(...times.map((time) => time.getTime()))) : null
  };
}

/**
 * Current rate such that `1 unit of from == rate units of to`, for anything that is stored or suggested for storing.
 * Fiat/fiat pairs come straight from Frankfurter; any pair involving a crypto asset bridges through Binance's USDT quote.
 * Throws a 502 ({@link PriceUnavailableError}) when a needed crypto price is outdated or missing.
 */
export async function getExchangeRate(from: string, to: string): Promise<number> {
  const { rate, outdatedCode } = await lookupRate(from, to);
  if (outdatedCode) throw new PriceUnavailableError(outdatedCode);
  return rate;
}

/** The rate for showing a figure, never for storing one: `stale` marks an outdated crypto price, `asOf` is when the oldest price used was fetched, `null` means there is no rate. */
export async function getDisplayRate(from: string, to: string): Promise<{ rate: number; stale: boolean; asOf: Date | null } | null> {
  try {
    const { rate, outdatedCode, asOf } = await lookupRate(from, to);
    return { rate, stale: outdatedCode !== null, asOf };
  } catch {
    return null;
  }
}
