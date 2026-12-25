import {
  getCryptoCurrencies,
  getCryptoUsdtPrice
} from "../providers/binance/services/read.service.js";
import { getBinanceTickerFetchedAt } from "../providers/binance/binance.client.js";
import { isTickerStale } from "../providers/binance/utils/isTickerStale.js";
import { PriceOutageError } from "../utils/priceOutageError.js";
import {
  getFiatCodeMatcher,
  getFiatCurrencies,
  getFiatExchangeRate
} from "../providers/frankfurter/services/read.service.js";
import { HttpError } from "../../../utils/httpError.js";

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

// USD value of 1 unit of `code`, bridging crypto through Binance's USDT quote. `outdated` is set when the price list is old.
async function usdValueOf(code: string, codeIsFiat: boolean): Promise<{ usd: number; outdated: boolean }> {
  if (codeIsFiat) {
    return { usd: code === "USD" ? 1 : await getFiatExchangeRate(code, "USD"), outdated: false };
  }
  if (code === "USDT") return { usd: 1, outdated: false };

  let price: number | null;
  try {
    price = await getCryptoUsdtPrice(code);
  } catch {
    throw new PriceOutageError(code);
  }
  if (price === null) {
    throw new HttpError(502, `Exchange rate is unavailable for ${code}: no current price is published for it`);
  }
  const fetchedAt = getBinanceTickerFetchedAt();
  return { usd: price, outdated: fetchedAt !== null && isTickerStale(fetchedAt) };
}

async function lookupRate(from: string, to: string): Promise<{ rate: number; outdatedCode: string | null }> {
  const fromCode = from.trim().toUpperCase();
  const toCode = to.trim().toUpperCase();
  if (fromCode === toCode) return { rate: 1, outdatedCode: null };

  const isFiat = await getFiatCodeMatcher();
  const fromIsFiat = isFiat(fromCode);
  const toIsFiat = isFiat(toCode);

  if (fromIsFiat && toIsFiat) {
    return { rate: await getFiatExchangeRate(fromCode, toCode), outdatedCode: null };
  }

  const [perFrom, perTo] = await Promise.all([
    usdValueOf(fromCode, fromIsFiat),
    usdValueOf(toCode, toIsFiat)
  ]);

  return {
    rate: perFrom.usd / perTo.usd,
    outdatedCode: perFrom.outdated ? fromCode : perTo.outdated ? toCode : null
  };
}

/**
 * Current rate such that `1 unit of from == rate units of to`, for anything that is stored or suggested for storing.
 * Fiat/fiat pairs come straight from Frankfurter; any pair involving a crypto asset bridges through Binance's USDT quote.
 * Throws a 502 when a needed crypto price is outdated ({@link PriceOutageError}) or not published.
 */
export async function getExchangeRate(from: string, to: string): Promise<number> {
  const { rate, outdatedCode } = await lookupRate(from, to);
  if (outdatedCode) throw new PriceOutageError(outdatedCode);
  return rate;
}

/** The rate for showing a figure, never for storing one: `stale` marks an outdated crypto price, `null` means there is no rate. */
export async function getDisplayRate(from: string, to: string): Promise<{ rate: number; stale: boolean } | null> {
  try {
    const { rate, outdatedCode } = await lookupRate(from, to);
    return { rate, stale: outdatedCode !== null };
  } catch {
    return null;
  }
}
