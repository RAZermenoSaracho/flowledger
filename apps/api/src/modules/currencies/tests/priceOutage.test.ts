import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let binanceUp = true;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  binanceUp = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
  globalThis.fetch = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input));
    if (url.hostname === "api.binance.com") {
      if (!binanceUp) throw new Error("Binance down");
      // Halted pairs are only left out when the request asks for traded ones.
      const traded = [{ symbol: "BTCUSDT", price: "60000" }];
      return json(url.searchParams.get("symbolStatus") === "TRADING" ? traded : [...traded, { symbol: "XMRUSDT", price: "120" }]);
    }
    if (url.pathname === "/currencies") return json({ MXN: "m", USD: "u" });
    return json({ rates: { [url.searchParams.get("to")!]: 20 } });
  }) as typeof fetch;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const rates = () => import("../services/read.service.js");

async function outage() {
  const service = await rates();
  await service.getExchangeRate("BTC", "USD");
  binanceUp = false;
  vi.advanceTimersByTime(3 * 60_000);
  return service;
}

describe("crypto price outage", () => {
  it("refuses an outdated price for anything stored, with a 502", async () => {
    const { getExchangeRate } = await outage();
    await expect(getExchangeRate("BTC", "USD")).rejects.toMatchObject({
      statusCode: 502,
      message: "The current price of BTC is unavailable. Try again later."
    });
  });

  it("keeps showing the outdated price, marked as such", async () => {
    const { getDisplayRate } = await outage();
    expect(await getDisplayRate("BTC", "USD")).toEqual({ rate: 60000, stale: true });
  });

  it("leaves conversions that need no crypto price working", async () => {
    const { getExchangeRate } = await outage();
    expect(await getExchangeRate("BTC", "BTC")).toBe(1);
    expect(await getExchangeRate("USDT", "USD")).toBe(1);
    expect(await getExchangeRate("USD", "MXN")).toBe(20);
  });

  it("is retryable when no price list could ever be loaded", async () => {
    binanceUp = false;
    const { getExchangeRate } = await rates();
    await expect(getExchangeRate("BTC", "USD")).rejects.toMatchObject({ statusCode: 502 });
  });
});

describe("coin that is no longer traded", () => {
  it("has no rate to store or show", async () => {
    const { getExchangeRate, getDisplayRate } = await rates();
    await expect(getExchangeRate("XMR", "USD")).rejects.toMatchObject({ statusCode: 502 });
    expect(await getDisplayRate("XMR", "USD")).toBeNull();
  });

  it("is left out of a converted total, which says so", async () => {
    const { createDisplayConverter } = await import("../utils/displayConverter.js");
    const converter = createDisplayConverter("USD");

    expect((await converter.convert(new Prisma.Decimal(2), "XMR")).value).toBeNull();
    expect((await converter.convert(new Prisma.Decimal("0.5"), "BTC")).value?.toString()).toBe("30000");
    expect(converter.notes()).toEqual({ partial: true, excluded: ["XMR"], disclosures: ["rates_missing"] });
  });
});
