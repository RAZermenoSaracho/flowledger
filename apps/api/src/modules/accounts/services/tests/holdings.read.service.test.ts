import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { serialize } from "../../../../utils/serialize.js";

vi.mock("../../../currencies/services/read.service.js", async () =>
  (await import("../../../../tests/helpers/rateServiceMock.js")).rateServiceMock()
);
vi.mock("../../../currencies/providers/binance/services/read.service.js", () => ({
  getCryptoUsdtPrice: vi.fn()
}));
vi.mock("../../../currencies/providers/binance/binance.client.js", () => ({
  getBinanceTickerFetchedAt: vi.fn()
}));

const { getExchangeRate } = await import("../../../currencies/services/read.service.js");
const { getCryptoUsdtPrice } = await import("../../../currencies/providers/binance/services/read.service.js");
const { getBinanceTickerFetchedAt } = await import("../../../currencies/providers/binance/binance.client.js");
const { getAccountHoldings, valueHoldingsForAccounts } = await import("../holdings.read.service.js");

const rateMock = vi.mocked(getExchangeRate);
const priceMock = vi.mocked(getCryptoUsdtPrice);
const fetchedAtMock = vi.mocked(getBinanceTickerFetchedAt);
const dec = (value: string) => new Prisma.Decimal(value);
const FETCHED_AT = new Date("2026-11-16T10:00:00Z");

function row(code: string, extra: Record<string, unknown> = {}) {
  return {
    id: `h-${code}`,
    userId: "user-1",
    accountId: "acc-1",
    kind: "crypto",
    code,
    quantity: dec("1"),
    manualUnitPrice: null,
    manualPriceCurrency: null,
    manualPricedAt: null,
    exchange: null,
    quoteCurrency: null,
    ...extra
  };
}

function seed(holdings: unknown[], account: Record<string, unknown> = {}) {
  prismaMock.account.findFirst.mockResolvedValue({
    id: "acc-1",
    currency: "USD",
    type: "investment",
    initialBalance: dec("0"),
    ...account
  } as never);
  prismaMock.transaction.findMany.mockResolvedValue([]);
  prismaMock.holding.findMany.mockResolvedValue(holdings as never);
}

beforeEach(() => {
  rateMock.mockImplementation(async (from, to) => (from === to ? 1 : from === "USDT" && to === "USD" ? 1 : 17));
  priceMock.mockResolvedValue(60000);
  fetchedAtMock.mockReturnValue(FETCHED_AT);
});

afterEach(() => vi.useRealTimers());

describe("getAccountHoldings", () => {
  it("throws a 404 for an account the user does not own, scoping the lookup by userId", async () => {
    prismaMock.account.findFirst.mockResolvedValue(null);
    await expect(getAccountHoldings("user-1", "other")).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.account.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "other", userId: "user-1" } })
    );
    expect(prismaMock.holding.findMany).not.toHaveBeenCalled();
  });

  it("scopes holdings by user and account without reading transactions and returns exact strings with the aggregate", async () => {
    seed(
      [
        row("USD", { kind: "fiat", quantity: dec("250") }),
        row("BTC", { quantity: dec("0.010000000000000001") })
      ],
      { initialBalance: dec("1000") }
    );

    const body = serialize(await getAccountHoldings("user-1", "acc-1"));

    expect(prismaMock.holding.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-1", accountId: { in: ["acc-1"] } } })
    );
    expect(prismaMock.transaction.findMany).not.toHaveBeenCalled();
    expect(body.holdings[1]).toMatchObject({
      code: "BTC",
      quantity: "0.010000000000000001",
      manualUnitPrice: null,
      valuation: { source: "market", unitPrice: "60000", priceCurrency: "USDT", valuedAt: FETCHED_AT.toISOString() }
    });
    expect(body.valuation).toEqual({
      currency: "USD",
      value: "850.00",
      status: "complete",
      missingCount: 0,
      holdingCount: 2
    });
  });

  it("returns an empty list and a zero aggregate for an account without holdings", async () => {
    seed([]);
    const body = await getAccountHoldings("user-1", "acc-1");
    expect(body.holdings).toEqual([]);
    expect(body.valuation).toMatchObject({ value: "0.00", status: "empty", missingCount: 0 });
  });

  it("values a market holding in an MXN account through the existing rate", async () => {
    seed([row("BTC", { quantity: dec("0.5") })], { currency: "MXN" });
    rateMock.mockImplementation(async (from, to) => (from === "USDT" && to === "MXN" ? 17 : 1));
    const body = await getAccountHoldings("user-1", "acc-1");
    expect(body.holdings[0]!.valuation).toMatchObject({ unitPrice: "60000", priceCurrency: "USDT", value: "510000.00" });
  });

  it("lets a manual price win over the market and keeps its own time; clearing it falls back to market", async () => {
    const pricedAt = new Date("2025-01-01T00:00:00Z");
    seed([row("BTC", { manualUnitPrice: dec("55000"), manualPriceCurrency: "USD", manualPricedAt: pricedAt })]);
    const overridden = (await getAccountHoldings("user-1", "acc-1")).holdings[0]!;
    expect(overridden.valuation).toMatchObject({ source: "manual", unitPrice: "55000", value: "55000.00", valuedAt: pricedAt.toISOString() });
    expect(priceMock).not.toHaveBeenCalled();

    seed([row("BTC")]);
    expect((await getAccountHoldings("user-1", "acc-1")).holdings[0]!.valuation.source).toBe("market");
  });

  it("keeps using the last known price after an outage, with the original fetch time", async () => {
    seed([row("BTC")]);
    const earlier = new Date("2026-11-16T07:00:00Z");
    fetchedAtMock.mockReturnValue(earlier);
    const valuation = (await getAccountHoldings("user-1", "acc-1")).holdings[0]!.valuation;
    expect(valuation).toMatchObject({ source: "market", valuedAt: earlier.toISOString(), value: "60000.00" });
  });

  it.each([
    ["just over twice the refresh interval", 120_001, true],
    ["within twice the refresh interval", 120_000, false]
  ])("flags a crypto price whose list is %s", async (_case, age, stale) => {
    vi.useFakeTimers({ now: FETCHED_AT.getTime() + age });
    seed([row("BTC"), row("USDT")]);
    priceMock.mockImplementation(async (code) => (code === "USDT" ? 1 : 60000));
    fetchedAtMock.mockReturnValue(FETCHED_AT);
    rateMock.mockResolvedValue(1);
    const { holdings } = await getAccountHoldings("user-1", "acc-1");
    expect(holdings[0]!.marketQuote).toEqual({
      provider: "binance",
      price: "60000",
      currency: "USDT",
      quotedAt: FETCHED_AT.toISOString(),
      checkedAt: FETCHED_AT.toISOString(),
      stale,
      failureReason: stale ? "unavailable" : null
    });
    expect(holdings[0]!.valuation).toMatchObject({ source: "market", value: "60000.00" });
    expect(holdings[1]!.marketQuote).toBeNull();
  });

  it("reports an unsupported code as missing, partial, and never 0", async () => {
    seed([row("USD", { kind: "fiat", quantity: dec("100") }), row("XYZ")]);
    priceMock.mockResolvedValue(null);
    const body = await getAccountHoldings("user-1", "acc-1");
    expect(body.holdings[1]!.valuation).toMatchObject({ value: null, missingReason: "unsupported", source: null });
    expect(body.valuation).toMatchObject({ value: "100.00", status: "partial", missingCount: 1 });
  });

  it("reports price_unavailable, not 0, when the price lookup throws with no data", async () => {
    seed([row("BTC")]);
    priceMock.mockRejectedValue(new Error("Binance responded with 503"));
    const body = await getAccountHoldings("user-1", "acc-1");
    expect(body.holdings[0]!.valuation).toMatchObject({ value: null, missingReason: "price_unavailable" });
    expect(body.valuation).toMatchObject({ value: "0.00", status: "partial" });
  });

  it("reports rate_unavailable when the conversion fails without failing the request", async () => {
    seed([row("BTC", { manualUnitPrice: dec("1"), manualPriceCurrency: "XXX" })]);
    rateMock.mockRejectedValue(new Error("no rate"));
    const body = await getAccountHoldings("user-1", "acc-1");
    expect(body.holdings[0]!.valuation.missingReason).toBe("rate_unavailable");
  });
});

describe("valueHoldingsForAccounts", () => {
  it("issues one scoped holding query for many accounts and values empty holding accounts", async () => {
    prismaMock.holding.findMany.mockResolvedValue([row("BTC")] as never);
    const result = await valueHoldingsForAccounts("user-1", [
      { id: "acc-1", currency: "USD", type: "crypto" },
      { id: "acc-2", currency: "USD", type: "investment" }
    ]);

    expect(prismaMock.holding.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.holding.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-1", accountId: { in: ["acc-1", "acc-2"] } } })
    );
    expect(result.get("acc-1")).toMatchObject({ value: "60000.00", holdingCount: 1 });
    expect(result.get("acc-2")).toMatchObject({ value: "0.00", status: "empty", holdingCount: 0 });
  });

  it("does not query when there are no accounts", async () => {
    expect((await valueHoldingsForAccounts("user-1", [])).size).toBe(0);
    expect(prismaMock.holding.findMany).not.toHaveBeenCalled();
  });
});

describe("stablecoin and cash", () => {
  it("counts USDT and fiat cash once each and invents no timestamp", async () => {
    seed([row("USDT", { quantity: dec("10") }), row("USD", { kind: "fiat", quantity: dec("20") })]);
    priceMock.mockResolvedValue(1);
    const result = await getAccountHoldings("user-1", "acc-1");
    expect(result.valuation).toMatchObject({ value: "30.00", holdingCount: 2 });
    expect(result.holdings[0]!.valuation).toMatchObject({ source: "market", valuedAt: null });
    expect(result.holdings[1]!.valuation).toMatchObject({ source: "cash", valuedAt: null });
    expect(priceMock).toHaveBeenCalledTimes(1);
    expect(prismaMock.transaction.findMany).not.toHaveBeenCalled();
  });

  it("returns null for bank accounts even if a stored holding exists", async () => {
    prismaMock.holding.findMany.mockResolvedValue([row("BTC")] as never);
    const result = await valueHoldingsForAccounts("user-1", [{ id: "acc-1", currency: "USD", type: "checking" }]);
    expect(result.get("acc-1")).toBeNull();
    expect(prismaMock.holding.findMany).not.toHaveBeenCalled();
  });
});

describe("holding metadata", () => {
  it("returns name, unit and nullable code", async () => {
    seed([row("", { code: null, kind: "other", name: "Gold", unit: "oz", manualUnitPrice: dec("2"), manualPriceCurrency: "EUR" })]);
    rateMock.mockResolvedValue(1.5);
    const result = await getAccountHoldings("user-1", "acc-1");
    expect(result.holdings[0]).toMatchObject({ code: null, name: "Gold", unit: "oz", valuation: { source: "manual", priceCurrency: "EUR", value: "3.00" } });
    expect(priceMock).not.toHaveBeenCalled();
  });
});

describe("provider-linked security holdings", () => {
  const QUOTED_AT = new Date("2026-11-16T20:59:00Z");
  const CHECKED_AT = new Date("2026-11-16T21:05:00Z");
  const linked = (code: string, extra: Record<string, unknown> = {}) =>
    row(code, { kind: "stock", exchange: "XNGS", quoteCurrency: "USD", quantity: dec("10"), ...extra });
  const quoteRow = (extra: Record<string, unknown> = {}) => ({
    symbol: "AAPL",
    exchange: "XNGS",
    currency: "USD",
    price: dec("352.78"),
    quotedAt: QUOTED_AT,
    checkedAt: CHECKED_AT,
    marketOpen: false,
    failedAt: null,
    failureReason: null,
    failureCount: 0,
    nextAttemptAt: CHECKED_AT,
    ...extra
  });

  it("loads quotes with one query, values from the quote and attaches marketQuote", async () => {
    seed([linked("AAPL"), linked("MSFT", { id: "h-2" }), row("BTC", { id: "h-3" })]);
    prismaMock.securityQuote.findMany.mockResolvedValue([quoteRow()] as never);

    const result = await getAccountHoldings("user-1", "acc-1");

    expect(prismaMock.securityQuote.findMany).toHaveBeenCalledTimes(1);
    expect(result.holdings[0]).toMatchObject({
      exchange: "XNGS",
      quoteCurrency: "USD",
      valuation: { source: "market", unitPrice: "352.78", valuedAt: QUOTED_AT.toISOString(), value: "3527.80" },
      marketQuote: {
        provider: "twelve_data",
        price: "352.78",
        currency: "USD",
        quotedAt: QUOTED_AT.toISOString(),
        checkedAt: CHECKED_AT.toISOString(),
        stale: false,
        failureReason: null
      }
    });
    expect(result.holdings[1]).toMatchObject({
      marketQuote: { price: null, quotedAt: null, stale: false },
      valuation: { value: null, missingReason: "price_unavailable" }
    });
    expect(result.holdings[2]!.marketQuote).toMatchObject({ provider: "binance" });
    expect(result.valuation).toMatchObject({ status: "partial", missingCount: 1 });
  });

  it("treats a quote in another currency than the holding's quoteCurrency as unavailable", async () => {
    seed([linked("AAPL", { quoteCurrency: "MXN" })]);
    prismaMock.securityQuote.findMany.mockResolvedValue([quoteRow()] as never);
    const result = await getAccountHoldings("user-1", "acc-1");
    expect(result.holdings[0]!.valuation).toMatchObject({ value: null, missingReason: "price_unavailable" });
  });

  it("marks a failed attempt stale but keeps the stored price in the value", async () => {
    seed([linked("AAPL")]);
    prismaMock.securityQuote.findMany.mockResolvedValue(
      [quoteRow({ failedAt: new Date("2026-11-17T09:00:00Z"), failureReason: "unavailable", failureCount: 1 })] as never
    );
    const result = await getAccountHoldings("user-1", "acc-1");
    expect(result.holdings[0]!.marketQuote).toMatchObject({ stale: true, failureReason: "unavailable", price: "352.78" });
    expect(result.holdings[0]!.valuation.value).toBe("3527.80");
  });

  it("shows the market reference while a manual price overrides it", async () => {
    seed([linked("AAPL", { manualUnitPrice: dec("340"), manualPriceCurrency: "USD", manualPricedAt: CHECKED_AT })]);
    prismaMock.securityQuote.findMany.mockResolvedValue([quoteRow()] as never);
    const result = await getAccountHoldings("user-1", "acc-1");
    expect(result.holdings[0]).toMatchObject({ valuation: { source: "manual", value: "3400.00" }, marketQuote: { price: "352.78" } });
  });

  it("never queries quotes when no holding is linked", async () => {
    seed([row("BTC")]);
    await getAccountHoldings("user-1", "acc-1");
    expect(prismaMock.securityQuote.findMany).not.toHaveBeenCalled();
  });
});
