import {
  fetchFrankfurterCurrencies,
  fetchFrankfurterRate
} from "../frankfurter.client.js";
import { describeError } from "../../../../../utils/describeError.js";

type FiatCurrency = { code: string; name: string; type: "fiat" };

type FiatCache = {
  data: FiatCurrency[];
  fetchedAt: number;
};

const TTL_MS = 24 * 60 * 60 * 1000;
const RATE_TTL_MS = 5 * 60 * 1000;

let cache: FiatCache | null = null;
const rateCache = new Map<string, { rate: number; fetchedAt: number }>();

/** Lists supported fiat currencies, cached for 24h; returns `[]` if Frankfurter is unreachable. */
export async function getFiatCurrencies(): Promise<FiatCurrency[]> {
  const now = Date.now();
  if (cache && now - cache.fetchedAt < TTL_MS) {
    return cache.data;
  }

  try {
    const raw = await fetchFrankfurterCurrencies();
    const data: FiatCurrency[] = Object.entries(raw).map(([code, name]) => ({
      code,
      name,
      type: "fiat"
    }));
    cache = { data, fetchedAt: now };
    return data;
  } catch (err) {
    console.error("Failed to fetch fiat currencies from Frankfurter:", describeError(err));
    return [];
  }
}

/**
 * Predicate for "is this code fiat": USD and every code Frankfurter lists. While that list is unavailable, every
 * ISO 4217 code counts as fiat, so an outage never hands a fiat code to the crypto price source.
 */
export async function getFiatCodeMatcher(): Promise<(code: string) => boolean> {
  const currencies = await getFiatCurrencies();
  const codes = new Set(
    currencies.length > 0 ? currencies.map((currency) => currency.code) : Intl.supportedValuesOf("currency")
  );
  return (code) => code === "USD" || codes.has(code);
}

/** Resolves the live rate between two fiat currencies, caching each pair for 5 minutes. */
export async function getFiatExchangeRate(
  from: string,
  to: string
): Promise<number> {
  if (from === to) return 1;

  const cacheKey = `${from}:${to}`;
  const now = Date.now();
  const cached = rateCache.get(cacheKey);
  if (cached && now - cached.fetchedAt < RATE_TTL_MS) {
    return cached.rate;
  }

  const rate = await fetchFrankfurterRate(from, to);
  rateCache.set(cacheKey, { rate, fetchedAt: now });
  return rate;
}
