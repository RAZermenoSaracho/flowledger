import { afterEach, beforeEach } from "vitest";

const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|\[?::1\]?)$/;

const FRANKFURTER_CURRENCIES = { EUR: "Euro", GBP: "British Pound", MXN: "Mexican Peso", USD: "United States Dollar" };
const BINANCE_TICKERS = [
  { symbol: "BTCUSDT", price: "50000.00" },
  { symbol: "ETHUSDT", price: "2500.00" },
  { symbol: "SOLUSDT", price: "100.00" }
];

const realFetch = globalThis.fetch;

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

/**
 * Test-wide replacement for `fetch`: loopback requests pass through, the Frankfurter and Binance endpoints the
 * currency clients call get small canned answers, and any other URL rejects naming its host so a test cannot
 * silently reach a live third party.
 */
export async function guardedFetch(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);

  if (LOOPBACK.test(url.hostname)) return realFetch(input, init);

  if (url.hostname === "api.frankfurter.app") {
    if (url.pathname === "/currencies") return jsonResponse(FRANKFURTER_CURRENCIES);
    if (url.pathname === "/latest") {
      const to = url.searchParams.get("to") ?? "";
      return jsonResponse({ base: url.searchParams.get("from"), rates: { [to]: 2 } });
    }
  }
  if (url.hostname === "api.binance.com" && url.pathname === "/api/v3/ticker/price") {
    return jsonResponse(BINANCE_TICKERS);
  }

  throw new Error(`Network access blocked in tests: ${url.host}${url.pathname} is not stubbed`);
}

/** Puts the guard back whenever a test or `vi.unstubAllGlobals` left another `fetch` in place. */
function install(): void {
  globalThis.fetch = guardedFetch as typeof fetch;
}

install();
beforeEach(install);
afterEach(install);
