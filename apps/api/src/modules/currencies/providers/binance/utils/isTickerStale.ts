/** How long a fetched Binance price list is reused before the next read refreshes it. */
export const TICKER_TTL_MS = 60 * 1000;

/**
 * Whether the price list is outdated: older than twice {@link TICKER_TTL_MS}, the same "twice the refresh interval" rule
 * as security quotes. Reads refresh an expired list first, so only a failing refresh leaves one that old.
 */
export function isTickerStale(fetchedAt: Date): boolean {
  return Date.now() - fetchedAt.getTime() > 2 * TICKER_TTL_MS;
}
