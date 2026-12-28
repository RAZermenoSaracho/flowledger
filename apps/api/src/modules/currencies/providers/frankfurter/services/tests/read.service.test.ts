import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../frankfurter.client.js", () => ({
  fetchFrankfurterCurrencies: vi.fn(),
  fetchFrankfurterRate: vi.fn()
}));

const { fetchFrankfurterCurrencies, fetchFrankfurterRate } = await import(
  "../../frankfurter.client.js"
);
const fetchFrankfurterCurrenciesMock = vi.mocked(fetchFrankfurterCurrencies);
const fetchFrankfurterRateMock = vi.mocked(fetchFrankfurterRate);

const { getFiatCodeMatcher, getFiatCurrencies, getFiatExchangeRate } =
  await import("../read.service.js");

const CURRENCIES_TTL_MS = 24 * 60 * 60 * 1000;
const RATE_TTL_MS = 5 * 60 * 1000;
let simulatedNow = Date.parse("2024-01-01T00:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers();
  simulatedNow += CURRENCIES_TTL_MS * 2;
  vi.setSystemTime(simulatedNow);
  fetchFrankfurterCurrenciesMock.mockReset();
  fetchFrankfurterRateMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("getFiatCurrencies", () => {
  it("maps the raw code->name record into a currency list", async () => {
    fetchFrankfurterCurrenciesMock.mockResolvedValue({
      USD: "US Dollar",
      MXN: "Mexican Peso"
    });

    const result = await getFiatCurrencies();

    expect(result).toEqual([
      { code: "USD", name: "US Dollar", type: "fiat" },
      { code: "MXN", name: "Mexican Peso", type: "fiat" }
    ]);
  });

  it("returns an empty array without throwing when the client fails and nothing was ever fetched", async () => {
    vi.resetModules();
    const fresh = await import("../read.service.js");
    fetchFrankfurterCurrenciesMock.mockRejectedValue(new Error("network down"));

    await expect(fresh.getFiatCurrencies()).resolves.toEqual([]);
  });

  it("serves the expired list when a refresh fails, and retries only after a pause", async () => {
    fetchFrankfurterCurrenciesMock.mockResolvedValue({ MXN: "Mexican Peso" });
    vi.setSystemTime((simulatedNow += CURRENCIES_TTL_MS * 10));
    const first = await getFiatCurrencies();
    fetchFrankfurterCurrenciesMock.mockRejectedValue(new Error("network down"));
    vi.setSystemTime((simulatedNow += CURRENCIES_TTL_MS + 1));

    expect(await getFiatCurrencies()).toEqual(first);
    expect(await getFiatCurrencies()).toEqual(first);
    expect(fetchFrankfurterCurrenciesMock).toHaveBeenCalledTimes(2);

    vi.setSystemTime((simulatedNow += 60 * 1000));
    await getFiatCurrencies();
    expect(fetchFrankfurterCurrenciesMock).toHaveBeenCalledTimes(3);
  });

  it("reuses cached data within the 24h TTL without re-fetching", async () => {
    fetchFrankfurterCurrenciesMock.mockResolvedValue({ USD: "US Dollar" });

    await getFiatCurrencies();
    await getFiatCurrencies();

    expect(fetchFrankfurterCurrenciesMock).toHaveBeenCalledTimes(1);
  });

  it("re-fetches once the TTL has elapsed", async () => {
    fetchFrankfurterCurrenciesMock.mockResolvedValue({ USD: "US Dollar" });
    await getFiatCurrencies();

    vi.setSystemTime(simulatedNow + CURRENCIES_TTL_MS + 1000);
    await getFiatCurrencies();

    expect(fetchFrankfurterCurrenciesMock).toHaveBeenCalledTimes(2);
  });
});

describe("getFiatCodeMatcher", () => {
  // Past any list cached by the tests above, which move the clock on their own.
  beforeEach(() => vi.setSystemTime((simulatedNow += CURRENCIES_TTL_MS * 10)));

  it("counts USD and the fetched codes as fiat", async () => {
    fetchFrankfurterCurrenciesMock.mockResolvedValue({ MXN: "Mexican Peso" });
    const isFiat = await getFiatCodeMatcher();

    expect(["USD", "MXN", "EUR"].map(isFiat)).toEqual([true, true, false]);
  });

  it("counts only Frankfurter's own codes as fiat when the list was never loaded", async () => {
    vi.resetModules();
    const fresh = await import("../read.service.js");
    fetchFrankfurterCurrenciesMock.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const isFiat = await fresh.getFiatCodeMatcher();

    expect(["USD", "EUR", "GBP", "AUD", "ARS", "BTC"].map(isFiat)).toEqual([true, true, true, true, false, false]);
  });
});

describe("getFiatExchangeRate", () => {
  it("returns 1 for the same currency without fetching", async () => {
    expect(await getFiatExchangeRate("USD", "USD")).toBe(1);
    expect(fetchFrankfurterRateMock).not.toHaveBeenCalled();
  });

  it("fetches and returns the live rate for a new pair", async () => {
    fetchFrankfurterRateMock.mockResolvedValue(17.5);

    expect(await getFiatExchangeRate("USD", "MXN")).toBe(17.5);
    expect(fetchFrankfurterRateMock).toHaveBeenCalledWith("USD", "MXN");
  });

  it("reuses a cached rate within the 5-minute TTL", async () => {
    fetchFrankfurterRateMock.mockResolvedValue(17.5);

    await getFiatExchangeRate("USD", "MXN");
    await getFiatExchangeRate("USD", "MXN");

    expect(fetchFrankfurterRateMock).toHaveBeenCalledTimes(1);
  });

  it("re-fetches a pair once its rate cache has expired", async () => {
    fetchFrankfurterRateMock.mockResolvedValue(17.5);
    await getFiatExchangeRate("USD", "MXN");

    vi.setSystemTime(simulatedNow + RATE_TTL_MS + 1000);
    fetchFrankfurterRateMock.mockResolvedValue(18);
    const rate = await getFiatExchangeRate("USD", "MXN");

    expect(fetchFrankfurterRateMock).toHaveBeenCalledTimes(2);
    expect(rate).toBe(18);
  });
});
