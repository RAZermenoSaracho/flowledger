import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// GBPUSDT and AUDUSDT no longer trade, but Binance still lists their frozen last price.
const TICKERS = [
  { symbol: "BTCUSDT", price: "60000" },
  { symbol: "EURUSDT", price: "1.05" },
  { symbol: "EURBTC", price: "0.00002" },
  { symbol: "GBPUSDT", price: "1.18" },
  { symbol: "AUDUSDT", price: "0.72" },
  { symbol: "USDTARS", price: "1000" }
];
const USD_PER: Record<string, number> = { USD: 1, EUR: 1.2, GBP: 1.25, AUD: 0.65 };

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
let frankfurterList = true;

beforeEach(() => {
  vi.resetModules();
  frankfurterList = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
  globalThis.fetch = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input));
    if (url.hostname === "api.binance.com") {
      return json(TICKERS);
    }
    if (!frankfurterList) throw new Error("Frankfurter down");
    if (url.pathname === "/currencies") return json({ AUD: "a", EUR: "e", GBP: "g", USD: "u" });
    const to = url.searchParams.get("to")!;
    return json({ rates: { [to]: USD_PER[url.searchParams.get("from")!]! / USD_PER[to]! } });
  }) as typeof fetch;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const service = () => import("../services/read.service.js");

describe("rate sources", () => {
  it.each(["GBP", "AUD", "EUR"])("converts %s with the fiat rate in both directions", async (code) => {
    const { getExchangeRate } = await service();
    expect(await getExchangeRate(code, "USD")).toBeCloseTo(USD_PER[code]!);
    expect(await getExchangeRate("USD", code)).toBeCloseTo(1 / USD_PER[code]!);
  });

  it("converts crypto to fiat with the fiat leg from Frankfurter", async () => {
    const { getExchangeRate } = await service();
    expect(await getExchangeRate("BTC", "GBP")).toBeCloseTo(60000 / 1.25);
  });

  it("lists each code once, a fiat code as fiat", async () => {
    const { listCurrencies } = await service();
    const { currencies, crypto } = await listCurrencies();
    expect(currencies.map((c) => c.code)).toEqual(["AUD", "BTC", "EUR", "GBP", "USD"]);
    expect(crypto.map((c) => c.code)).toEqual(["BTC"]);
  });

  it.each(["never loaded", "expired"])("during a Frankfurter outage with its list %s", async (state) => {
    const { getExchangeRate, listCurrencies } = await service();
    if (state === "expired") {
      vi.useFakeTimers({ toFake: ["Date"] });
      await listCurrencies();
      vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    }
    frankfurterList = false;

    for (const code of ["GBP", "AUD", "EUR"]) {
      await expect(getExchangeRate(code, "BTC")).rejects.toThrow("Frankfurter down");
    }
    expect(await getExchangeRate("ARS", "USDT")).toBeCloseTo(1 / 1000);
    expect(await getExchangeRate("BTC", "USDT")).toBe(60000);
    expect((await listCurrencies()).crypto.map((c) => c.code)).toEqual(["BTC"]);
  });
});
