import {
  getCryptoCurrencies,
  getCryptoUsdtPrice
} from "../providers/binance/services/read.service.js";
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

// USD value of 1 unit of `code`, bridging crypto through Binance's USDT quote.
async function usdValueOf(code: string, codeIsFiat: boolean): Promise<number> {
  if (codeIsFiat) {
    return code === "USD" ? 1 : getFiatExchangeRate(code, "USD");
  }

  const price = await getCryptoUsdtPrice(code);
  if (price === null) {
    throw new HttpError(502, `Exchange rate is unavailable for ${code}`);
  }
  return price;
}

/**
 * Live rate such that `1 unit of from == rate units of to`. Fiat/fiat pairs
 * come straight from Frankfurter; any pair involving a crypto asset bridges
 * through Binance's USDT quote.
 */
export async function getExchangeRate(from: string, to: string): Promise<number> {
  const fromCode = from.trim().toUpperCase();
  const toCode = to.trim().toUpperCase();
  if (fromCode === toCode) return 1;

  const isFiat = await getFiatCodeMatcher();
  const fromIsFiat = isFiat(fromCode);
  const toIsFiat = isFiat(toCode);

  if (fromIsFiat && toIsFiat) {
    return getFiatExchangeRate(fromCode, toCode);
  }

  const [usdPerFrom, usdPerTo] = await Promise.all([
    usdValueOf(fromCode, fromIsFiat),
    usdValueOf(toCode, toIsFiat)
  ]);

  return usdPerFrom / usdPerTo;
}
