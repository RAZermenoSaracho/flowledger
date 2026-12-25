import {
  fetchFrankfurterCurrencies,
  fetchFrankfurterRate
} from "../frankfurter.client.js";
import { FALLBACK_CURRENCY_CODES } from "../constants/fallbackCurrencyCodes.js";
import { describeError } from "../../../../../utils/describeError.js";

type FiatCurrency = { code: string; name: string; type: "fiat" };

type FiatCache = {
  data: FiatCurrency[];
  fetchedAt: number;
};

const TTL_MS = 24 * 60 * 60 * 1000;
const RATE_TTL_MS = 5 * 60 * 1000;
const LIST_RETRY_MS = 60 * 1000;

let cache: FiatCache | null = null;
// After a failed list refresh, no retry until this time, so an outage does not stall every conversion.
let retryAfter = 0;
const rateCache = new Map<string, { rate: number; fetchedAt: number }>();

/**
 * Lists supported fiat currencies, cached for 24h. When a refresh fails the last known list is served, even if expired,
 * and no retry is made for a minute; returns `[]` only when no list was ever fetched.
 */
export async function getFiatCurrencies(): Promise<FiatCurrency[]> {
  const now = Date.now();
  if (cache && now - cache.fetchedAt < TTL_MS) {
    return cache.data;
  }
  if (now < retryAfter) return cache?.data ?? [];

  try {
    const raw = await fetchFrankfurterCurrencies();
    const data: FiatCurrency[] = Object.entries(raw).map(([code, name]) => ({
      code,
      name,
      type: "fiat"
    }));
    cache = { data, fetchedAt: now };
    retryAfter = 0;
    return data;
  } catch (err) {
    console.error("Failed to fetch fiat currencies from Frankfurter:", describeError(err));
    retryAfter = now + LIST_RETRY_MS;
    return cache?.data ?? [];
  }
}

/**
 * Predicate for "is this code fiat": USD and every code Frankfurter lists. When no list was ever fetched,
 * {@link FALLBACK_CURRENCY_CODES} stands in, so an outage never hands those codes to the crypto price source.
 */
export async function getFiatCodeMatcher(): Promise<(code: string) => boolean> {
  const currencies = await getFiatCurrencies();
  const codes = new Set(
    currencies.length > 0 ? currencies.map((currency) => currency.code) : FALLBACK_CURRENCY_CODES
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

/** When the cached rate of this pair was fetched, or `null` if it never was. */
export function getFiatRateFetchedAt(from: string, to: string): Date | null {
  const cached = rateCache.get(`${from}:${to}`);
  return cached ? new Date(cached.fetchedAt) : null;
}
