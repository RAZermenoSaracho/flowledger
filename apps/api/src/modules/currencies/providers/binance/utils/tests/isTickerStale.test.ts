import { afterEach, describe, expect, it, vi } from "vitest";
import { TICKER_TTL_MS, isTickerStale } from "../isTickerStale.js";

afterEach(() => vi.useRealTimers());

describe("isTickerStale", () => {
  it("is true only past twice the refresh interval", () => {
    const fetchedAt = new Date("2026-11-16T10:00:00Z");
    vi.useFakeTimers({ now: fetchedAt.getTime() + 2 * TICKER_TTL_MS });
    expect(isTickerStale(fetchedAt)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(isTickerStale(fetchedAt)).toBe(true);
  });
});
