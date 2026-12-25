import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../providers/binance/services/read.service.js", () => ({
  getCryptoCurrencies: vi.fn(),
  getCryptoUsdtPrice: vi.fn()
}));

vi.mock("../../providers/frankfurter/services/read.service.js", () => ({
  getFiatCodeMatcher: vi.fn(),
  getFiatCurrencies: vi.fn(),
  getFiatExchangeRate: vi.fn(),
  getFiatRateFetchedAt: vi.fn(() => null)
}));

vi.mock("../../../../db/prisma.js", () => ({ prisma: { securityQuote: { upsert: vi.fn(), findUnique: vi.fn() } } }));

const { getCryptoCurrencies, getCryptoUsdtPrice } =
  await import("../../providers/binance/services/read.service.js");
const { getFiatCodeMatcher, getFiatCurrencies, getFiatExchangeRate } =
  await import("../../providers/frankfurter/services/read.service.js");

const getCryptoCurrenciesMock = vi.mocked(getCryptoCurrencies);
const getCryptoUsdtPriceMock = vi.mocked(getCryptoUsdtPrice);
const getFiatCurrenciesMock = vi.mocked(getFiatCurrencies);
const getFiatExchangeRateMock = vi.mocked(getFiatExchangeRate);
const getFiatCodeMatcherMock = vi.mocked(getFiatCodeMatcher);

/** Makes every code fiat except the ones named. */
function cryptoCodes(...codes: string[]) {
  getFiatCodeMatcherMock.mockResolvedValue((code) => !codes.includes(code));
}

const { getExchangeRate, listCurrencies } = await import("../read.service.js");

beforeEach(() => {
  cryptoCodes();
});

describe("listCurrencies", () => {
  it("combines fiat and crypto lists, each sorted by code, plus a combined sorted list", async () => {
    cryptoCodes("BTC", "ETH");
    getFiatCurrenciesMock.mockResolvedValue([
      { code: "USD", name: "US Dollar", type: "fiat" },
      { code: "MXN", name: "Mexican Peso", type: "fiat" }
    ]);
    getCryptoCurrenciesMock.mockResolvedValue([
      { code: "ETH", name: "ETH", type: "crypto" },
      { code: "BTC", name: "BTC", type: "crypto" }
    ]);

    const result = await listCurrencies();

    expect(result.fiat.map((c) => c.code)).toEqual(["MXN", "USD"]);
    expect(result.crypto.map((c) => c.code)).toEqual(["BTC", "ETH"]);
    expect(result.currencies.map((c) => c.code)).toEqual([
      "BTC",
      "ETH",
      "MXN",
      "USD"
    ]);
  });
});

describe("getExchangeRate", () => {
  it("returns 1 for the same currency (case-insensitive/trimmed) without any lookups", async () => {
    expect(await getExchangeRate(" usd ", "USD")).toBe(1);
    expect(getFiatCodeMatcherMock).not.toHaveBeenCalled();
  });

  it("uses the fiat rate directly for a fiat/fiat pair", async () => {
    getFiatExchangeRateMock.mockResolvedValue(17.5);

    const rate = await getExchangeRate("USD", "MXN");

    expect(getFiatExchangeRateMock).toHaveBeenCalledWith("USD", "MXN");
    expect(rate).toBe(17.5);
    expect(getCryptoUsdtPriceMock).not.toHaveBeenCalled();
  });

  it("bridges a crypto/fiat pair through USDT prices", async () => {
    cryptoCodes("BTC");
    getCryptoUsdtPriceMock.mockResolvedValue(60000);

    const rate = await getExchangeRate("BTC", "USD");

    // usdPerFrom (BTC) = 60000, usdPerTo (USD, fiat) = 1 -> rate = 60000
    expect(rate).toBe(60000);
  });

  it("bridges a crypto/crypto pair through USDT prices on both sides", async () => {
    cryptoCodes("BTC", "ETH");
    getCryptoUsdtPriceMock.mockImplementation(async (code) =>
      code === "BTC" ? 60000 : 3000
    );

    const rate = await getExchangeRate("BTC", "ETH");

    expect(rate).toBe(20);
  });

  it("throws a 502 when a crypto asset has no resolvable USDT price", async () => {
    cryptoCodes("UNKNOWN");
    getCryptoUsdtPriceMock.mockResolvedValue(null);

    await expect(getExchangeRate("UNKNOWN", "USD")).rejects.toThrow(
      "Price unavailable for UNKNOWN"
    );
  });

  it("keeps converting crypto at the last known price while Binance is down (the price lookup serves it)", async () => {
    cryptoCodes("BTC");
    getCryptoUsdtPriceMock.mockResolvedValue(59000);
    getFiatExchangeRateMock.mockResolvedValue(17);

    expect(await getExchangeRate("BTC", "USD")).toBe(59000);
    expect(await getExchangeRate("BTC", "MXN")).toBe(59000 / 17);
  });

  it("still fails a fiat pair when Frankfurter is down (fiat behavior unchanged)", async () => {
    getFiatExchangeRateMock.mockRejectedValue(new Error("Frankfurter down"));

    await expect(getExchangeRate("USD", "MXN")).rejects.toThrow("Frankfurter down");
    expect(getCryptoUsdtPriceMock).not.toHaveBeenCalled();
  });
});
