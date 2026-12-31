import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../../../currencies/services/read.service.js", () => ({
  getExchangeRate: vi.fn(),
  getDisplayRate: vi.fn()
}));
vi.mock("../../../currencies/providers/binance/services/read.service.js", () => ({
  getCryptoUsdtPrice: vi.fn()
}));
vi.mock("../../../currencies/providers/binance/binance.client.js", () => ({
  getBinanceTickerFetchedAt: vi.fn(() => new Date("2026-11-10T11:00:00Z"))
}));

const { getCryptoUsdtPrice } = await import("../../../currencies/providers/binance/services/read.service.js");
const { getDisplayRate, getExchangeRate } = await import("../../../currencies/services/read.service.js");
const { getAssetAllocationReport } = await import("../assetAllocation.service.js");

const dec = (n: number | string) => new Prisma.Decimal(n);

const account = (id: string, currency = "USD", type = "investment") => ({ id, name: `Acct ${id}`, type, currency, initialBalance: dec(0) });

let sequence = 0;
function holding(accountId: string, kind: string, extra: Record<string, unknown> = {}) {
  sequence += 1;
  return {
    id: `h${sequence}`,
    accountId,
    kind,
    code: null,
    name: `Holding ${sequence}`,
    unit: null,
    quantity: dec(1),
    manualUnitPrice: null,
    manualPriceCurrency: null,
    manualPricedAt: null,
    exchange: null,
    quoteCurrency: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...extra
  };
}

const manual = (price: number | string, currency = "USD") => ({
  manualUnitPrice: dec(price),
  manualPriceCurrency: currency,
  manualPricedAt: new Date("2026-11-01T00:00:00Z")
});

function quoteRow(symbol: string, extra: Record<string, unknown> = {}) {
  return {
    symbol,
    exchange: "XNGS",
    price: dec(100),
    currency: "USD",
    quotedAt: new Date("2026-11-10T10:00:00Z"),
    checkedAt: new Date("2026-11-10T10:00:00Z"),
    marketOpen: false,
    failedAt: null,
    failureReason: null,
    ...extra
  };
}

function seed(accounts: ReturnType<typeof account>[], holdings: ReturnType<typeof holding>[], quotes: unknown[] = []) {
  prismaMock.account.findMany.mockResolvedValue(accounts as never);
  prismaMock.transaction.findMany.mockResolvedValue([]);
  prismaMock.holding.findMany.mockResolvedValue(holdings as never);
  prismaMock.securityQuote.findMany.mockResolvedValue(quotes as never);
}

describe("getAssetAllocationReport", () => {
  beforeEach(() => {
    vi.mocked(getExchangeRate).mockReset();
    vi.mocked(getDisplayRate).mockReset();
    vi.mocked(getCryptoUsdtPrice).mockReset();
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "usd" } as never);
  });

  it("sums holdings per kind with percentages, largest first", async () => {
    seed(
      [account("a1"), account("a2", "USD", "crypto")],
      [
        holding("a1", "etf", manual(250)),
        holding("a2", "crypto", manual(500)),
        holding("a2", "crypto", manual(250))
      ]
    );

    await expect(getAssetAllocationReport("u1", {})).resolves.toEqual({
      currency: "USD",
      total: 1000,
      partial: false,
      rows: [
        { kind: "crypto", value: 750, percent: 75 },
        { kind: "etf", value: 250, percent: 25 }
      ],
      excluded: [],
      negativeCash: [],
      stale: [],
      accountsWithoutHoldings: [],
      oldestPriceAt: "2026-11-01T00:00:00.000Z"
    });
  });

  it("reads only the user's non-archived holding accounts", async () => {
    seed([], []);
    await getAssetAllocationReport("u1", {});
    expect(prismaMock.account.findMany.mock.calls[0]![0]!.where).toEqual({
      userId: "u1",
      isArchived: false,
      type: { in: ["investment", "crypto"] }
    });
  });

  it("sums exact values before rounding once per account currency and kind", async () => {
    seed(
      [account("a1")],
      [holding("a1", "other", manual("0.004")), holding("a1", "other", manual("0.004"))]
    );
    const report = await getAssetAllocationReport("u1", {});
    expect(report.total).toBe(0.01);
  });

  it("converts each account currency into the requested currency", async () => {
    vi.mocked(getDisplayRate).mockResolvedValue({ rate: 20, stale: false, asOf: null });
    seed([account("a1")], [holding("a1", "stock", manual(10))]);
    const report = await getAssetAllocationReport("u1", { currency: "MXN" });
    expect(report).toMatchObject({ currency: "MXN", total: 200, partial: false });
  });

  it("names a holding without a price and computes over the valued total", async () => {
    seed([account("a1")], [holding("a1", "etf", manual(100)), holding("a1", "other", { name: "Art" })]);
    const report = await getAssetAllocationReport("u1", {});
    expect(report).toMatchObject({
      partial: true,
      total: 100,
      rows: [{ kind: "etf", value: 100, percent: 100 }],
      excluded: ["Acct a1 · Art"]
    });
  });

  it("names accounts whose currency cannot be converted to the report currency", async () => {
    vi.mocked(getDisplayRate).mockResolvedValue(null);
    seed(
      [account("a1"), account("a2", "XYZ")],
      [holding("a1", "etf", manual(100)), holding("a2", "etf", manual(5, "XYZ"))]
    );
    const report = await getAssetAllocationReport("u1", {});
    expect(report).toMatchObject({ partial: true, total: 100, excluded: ["Acct a2"] });
  });

  it("counts a stale stored price but names it, and ignores staleness under a manual price", async () => {
    const stale = { failedAt: new Date("2026-11-10T11:00:00Z") };
    seed(
      [account("a1")],
      [
        holding("a1", "stock", { code: "AAA", exchange: "XNGS", quoteCurrency: "USD" }),
        holding("a1", "etf", { code: "BBB", exchange: "XNGS", quoteCurrency: "USD", ...manual(50) })
      ],
      [quoteRow("AAA", stale), quoteRow("BBB", stale)]
    );
    const report = await getAssetAllocationReport("u1", {});
    expect(report).toMatchObject({
      partial: false,
      total: 150,
      stale: [{ name: "Acct a1 · AAA", asOf: "2026-11-10T10:00:00.000Z" }],
      excluded: []
    });
  });

  it("names an outdated crypto price, and an account converted with an outdated rate, with the price time", async () => {
    vi.mocked(getCryptoUsdtPrice).mockResolvedValue(10);
    vi.mocked(getDisplayRate).mockImplementation(async (from) => ({
      rate: 1,
      stale: from === "BTC",
      asOf: new Date("2026-11-09T00:00:00Z")
    }));
    seed(
      [account("a1", "USD", "crypto"), account("a2", "BTC", "crypto")],
      [holding("a1", "crypto", { code: "ETH" }), holding("a2", "crypto", manual(1, "BTC"))]
    );

    await expect(getAssetAllocationReport("u1", {})).resolves.toMatchObject({
      partial: false,
      total: 11,
      stale: [
        { name: "Acct a1 · ETH", asOf: "2026-11-10T11:00:00.000Z" },
        { name: "Acct a2", asOf: "2026-11-09T00:00:00.000Z" }
      ]
    });
  });

  it("names each holding converted with an outdated USDT rate once, with the rate's time", async () => {
    vi.mocked(getCryptoUsdtPrice).mockResolvedValue(1);
    vi.mocked(getDisplayRate).mockResolvedValue({ rate: 0.00002, stale: true, asOf: new Date("2026-11-09T00:00:00Z") });
    seed(
      [account("a1", "BTC", "crypto")],
      [
        holding("a1", "crypto", { code: "USDT" }),
        holding("a1", "crypto", { code: "ABC", ...manual(3, "USDT") }),
        // Its quote (fetched at the mocked 2026-11-10) is outdated as well.
        holding("a1", "crypto", { code: "ETH" })
      ]
    );

    const report = await getAssetAllocationReport("u1", { currency: "BTC" });

    expect(report.stale).toEqual(
      ["USDT", "ABC", "ETH"].map((code) => ({ name: `Acct a1 · ${code}`, asOf: "2026-11-09T00:00:00.000Z" }))
    );
  });

  it("dates an outdated holding by the older of its quote time and its rate time", async () => {
    vi.mocked(getCryptoUsdtPrice).mockResolvedValue(1);
    vi.mocked(getDisplayRate).mockResolvedValue({ rate: 0.00002, stale: true, asOf: new Date("2026-11-11T00:00:00Z") });
    seed([account("a1", "BTC", "crypto")], [holding("a1", "crypto", { code: "ETH" })]);

    const report = await getAssetAllocationReport("u1", { currency: "BTC" });

    expect(report.stale).toEqual([{ name: "Acct a1 · ETH", asOf: "2026-11-10T11:00:00.000Z" }]);
  });

  it("dates the oldest price behind the total, ignoring cash and holdings left out", async () => {
    vi.mocked(getDisplayRate).mockResolvedValue(null);
    seed(
      [account("a1"), account("a2", "XYZ")],
      [
        holding("a1", "stock", { code: "AAA", exchange: "XNGS", quoteCurrency: "USD" }),
        holding("a1", "other", { ...manual(5), manualPricedAt: new Date("2026-03-02T00:00:00Z") }),
        holding("a2", "other", { ...manual(5, "XYZ"), manualPricedAt: new Date("2025-01-01T00:00:00Z") })
      ],
      [quoteRow("AAA")]
    );
    await expect(getAssetAllocationReport("u1", {})).resolves.toMatchObject({
      oldestPriceAt: "2026-03-02T00:00:00.000Z"
    });

    seed([account("a1")], [holding("a1", "fiat", { code: "USD" })]);
    await expect(getAssetAllocationReport("u1", {})).resolves.toMatchObject({ total: 1, oldestPriceAt: null });
  });

  it("names accounts without holdings and returns no rows", async () => {
    seed([account("a1")], []);
    await expect(getAssetAllocationReport("u1", {})).resolves.toMatchObject({
      total: 0,
      rows: [],
      partial: false,
      accountsWithoutHoldings: ["Acct a1"]
    });
  });

  it("counts positive account cash as Cash and leaves negative cash out, named and partial", async () => {
    seed([{ ...account("a"), initialBalance: dec(150) }, { ...account("b"), initialBalance: dec(-40) }], [holding("a", "stock", manual(850))]);
    const report = await getAssetAllocationReport("user-1", {});
    expect(report).toMatchObject({ total: 1000, partial: true, negativeCash: ["Acct b"], accountsWithoutHoldings: [] });
    expect(report.rows).toEqual([
      { kind: "stock", value: 850, percent: 85 },
      { kind: "fiat", value: 150, percent: 15 }
    ]);
  });
});
