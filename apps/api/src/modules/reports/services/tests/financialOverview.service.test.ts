import { Prisma } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../../../currencies/services/read.service.js", async () =>
  (await import("../../../../tests/helpers/rateServiceMock.js")).rateServiceMock()
);

vi.mock("../../../currencies/providers/binance/services/read.service.js", () => ({
  getCryptoUsdtPrice: vi.fn()
}));
vi.mock("../../../currencies/providers/binance/binance.client.js", () => ({
  getBinanceTickerFetchedAt: vi.fn(() => new Date("2026-11-10T11:00:00Z"))
}));

const { getCryptoUsdtPrice } = await import("../../../currencies/providers/binance/services/read.service.js");
const { getExchangeRate } = await import("../../../currencies/services/read.service.js");
const { getFinancialOverview } = await import("../financialOverview.service.js");
const rateMock = vi.mocked(getExchangeRate);

const dec = (n: number | string) => new Prisma.Decimal(n);
const NOW = new Date("2026-11-10T12:00:00Z");

function account(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    name: `Acct ${id}`,
    type: "checking",
    currency: "USD",
    initialBalance: dec(0),
    isArchived: false,
    providerAccounts: [],
    ...extra
  };
}

function tx(extra: Record<string, unknown>) {
  const merged = {
    accountId: null,
    transferToAccountId: null,
    type: "income",
    amount: dec(0),
    executionCurrency: "USD",
    date: new Date("2026-10-15T12:00:00Z"),
    categoryId: null,
    expenseOffsetCategoryId: null,
    ...extra
  };
  return { accountAmount: merged.amount, destinationAmount: merged.amount, ...merged };
}

function debt(
  acceptance: "proposed" | "accepted" | "rejected",
  amount: number,
  direction: "expense" | "income",
  extra: Record<string, unknown> = {}
) {
  return {
    userId: null,
    participantName: "Ana",
    currency: "USD",
    acceptance,
    shareAmount: dec(amount),
    paidAmount: dec(0),
    settlementRequests: [],
    sharedExpense: { ownerUserId: "user-1", title: "Dinner", transaction: { type: direction, name: "Dinner" } },
    ...extra
  };
}

function seed(opts: {
  accounts?: unknown[];
  transactions?: Record<string, unknown>[];
  debts?: unknown[];
  holdings?: unknown[];
  currency?: string | null;
}) {
  prismaMock.holding.findMany.mockResolvedValue((opts.holdings ?? []) as never);
  prismaMock.user.findUniqueOrThrow.mockResolvedValue({
    preferredCurrency: opts.currency === undefined ? "USD" : opts.currency
  } as never);
  prismaMock.account.findMany.mockResolvedValue((opts.accounts ?? []) as never);
  prismaMock.transaction.findMany.mockResolvedValue((opts.transactions ?? []) as never);
  prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue((opts.debts ?? []) as never);
}

async function overview(tz = "UTC") {
  const result = await getFinancialOverview("user-1", tz, NOW);
  if (result.netWorth.status !== "ok") throw new Error("net worth failed");
  return { ...result, netWorth: result.netWorth };
}

afterEach(() => vi.useRealTimers());

describe("net worth", () => {
  it("sums accounts, owed to me and I owe", async () => {
    seed({
      accounts: [account("a", { initialBalance: dec(1000) })],
      debts: [debt("accepted", 200, "expense"), debt("accepted", 50, "income")]
    });
    const { netWorth } = await overview();
    expect(netWorth).toMatchObject({ total: 1150, accounts: 1000, owedToMe: 200, iOwe: 50 });
  });

  it("scopes every query by userId", async () => {
    seed({});
    await overview();
    expect(prismaMock.account.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-1" } })
    );
    expect(prismaMock.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-1" } })
    );
  });

  it("reduces for a card debt and raises for an overpaid card", async () => {
    seed({
      accounts: [account("card", { type: "credit_card" })],
      transactions: [tx({ accountId: "card", type: "expense", amount: dec(300) })]
    });
    expect((await overview()).netWorth.total).toBe(-300);
    seed({
      accounts: [account("card", { type: "credit_card" })],
      transactions: [tx({ accountId: "card", type: "income", amount: dec(40) })]
    });
    expect((await overview()).netWorth.total).toBe(40);
  });

  it("leaves net worth unchanged by a same-currency transfer", async () => {
    seed({
      accounts: [account("a", { initialBalance: dec(500) }), account("b")],
      transactions: [tx({ accountId: "a", transferToAccountId: "b", type: "transfer", amount: dec(200) })]
    });
    const result = await overview();
    expect(result.netWorth.total).toBe(500);
    expect(result.disclosures).toEqual([]);
  });

  it("keeps native balances correct for a cross-currency transfer and shows no disclosure", async () => {
    rateMock.mockImplementation(async (from, to) => (from === "MXN" && to === "USD" ? 0.05 : 1));
    seed({
      accounts: [
        account("usd", { initialBalance: dec(500) }),
        account("mxn", { currency: "MXN" })
      ],
      transactions: [
        tx({
          accountId: "usd",
          transferToAccountId: "mxn",
          type: "transfer",
          amount: dec(100),
          executionCurrency: "USD",
          accountAmount: dec(100),
          destinationAmount: dec("1700")
        })
      ]
    });

    const result = await overview();

    expect(result.netWorth.total).toBe(485);
    expect(result.disclosures).toEqual([]);
  });

  it("leaves net worth unchanged by a debt settlement", async () => {
    seed({
      accounts: [account("a", { initialBalance: dec(100) })],
      transactions: [tx({ accountId: "a", type: "income", amount: dec(60) })],
      debts: [debt("accepted", 100, "expense", { paidAmount: dec(60) })]
    });
    const { netWorth } = await overview();
    expect(netWorth.total).toBe(200);
  });

  it("excludes archived accounts and discloses a non-zero archived balance", async () => {
    seed({
      accounts: [account("a", { initialBalance: dec(10) }), account("z", { initialBalance: dec(99), isArchived: true })]
    });
    const result = await overview();
    expect(result.netWorth.accounts).toBe(10);
    expect(result.disclosures).toContain("archived_balance_excluded");
  });

  it("names an item with a missing rate and marks the result partial", async () => {
    rateMock.mockImplementation(async (from) => {
      if (from === "XXX") throw new Error("no rate");
      return 1;
    });
    seed({
      accounts: [account("a", { initialBalance: dec(10) }), account("x", { currency: "XXX", initialBalance: dec(5) })]
    });
    const result = await overview();
    expect(result.netWorth).toMatchObject({ partial: true, excluded: ["Acct x"], accounts: 10 });
    expect(result.disclosures).toContain("rates_missing");
  });

  it("counts only accepted shares and reports proposed ones as awaiting", async () => {
    seed({
      debts: [
        debt("accepted", 200, "expense"),
        debt("proposed", 100, "expense"),
        debt("rejected", 50, "expense"),
        debt("accepted", 30, "income"),
        debt("proposed", 7, "income")
      ]
    });
    const { netWorth } = await overview();
    expect(netWorth).toMatchObject({ owedToMe: 200, iOwe: 30, awaitingAcceptance: 2 });
  });

  it("falls back to USD without a preferred currency", async () => {
    seed({ currency: null });
    expect((await overview()).currency).toBe("USD");
  });
});

function holdingRow(accountId: string, code: string, extra: Record<string, unknown> = {}) {
  return {
    id: `${accountId}-${code}`,
    userId: "user-1",
    accountId,
    kind: "crypto",
    code,
    quantity: dec(1),
    manualUnitPrice: null,
    manualPriceCurrency: null,
    manualPricedAt: null,
    ...extra
  };
}

describe("net worth with holdings", () => {
  const cash = (accountId: string, quantity: number) =>
    holdingRow(accountId, "USD", { kind: "fiat", quantity: dec(quantity) });

  it("counts holdings instead of the ledger balance, never both (4000 + 850 = 4850)", async () => {
    rateMock.mockResolvedValue(1);
    vi.mocked(getCryptoUsdtPrice).mockResolvedValue(60000);
    seed({
      accounts: [
        account("chk", { initialBalance: dec(4000) }),
        account("cry", { type: "crypto", initialBalance: dec(1000) })
      ],
      holdings: [cash("cry", 250), holdingRow("cry", "BTC", { quantity: dec("0.01") })]
    });
    const { netWorth } = await overview();
    expect(netWorth).toMatchObject({ total: 4850, accounts: 4850, partial: false });
  });

  it("lets a transfer into a holdings account lower net worth until the cash holding is edited", async () => {
    rateMock.mockResolvedValue(1);
    seed({
      accounts: [account("chk", { initialBalance: dec(1000) }), account("inv", { type: "investment" })],
      transactions: [tx({ accountId: "chk", transferToAccountId: "inv", type: "transfer", amount: dec(500) })],
      holdings: [cash("inv", 100)]
    });
    expect((await overview()).netWorth.accounts).toBe(600);
  });

  it("names a missing holding, marks partial and still counts the known subtotal", async () => {
    rateMock.mockResolvedValue(1);
    vi.mocked(getCryptoUsdtPrice).mockResolvedValue(null);
    seed({
      accounts: [account("cry", { type: "crypto", name: "Wallet" })],
      holdings: [cash("cry", 100), holdingRow("cry", "XYZ")]
    });
    const result = await overview();
    expect(result.netWorth).toMatchObject({ accounts: 100, partial: true, excluded: ["Wallet · XYZ"] });
    expect(result.disclosures).toContain("rates_missing");
  });

  it("discloses USDT-as-USD for market prices only, and zero value for accounts without holdings", async () => {
    rateMock.mockResolvedValue(1);
    vi.mocked(getCryptoUsdtPrice).mockResolvedValue(10);
    seed({
      accounts: [account("cry", { type: "crypto" })],
      holdings: [holdingRow("cry", "BTC")]
    });
    const withMarket = await overview();
    expect(withMarket.disclosures).toContain("crypto_usdt_as_usd");
    expect(withMarket.disclosures).not.toContain("investment_without_holdings");

    seed({
      accounts: [account("cry", { type: "crypto" }), account("inv", { type: "investment" })],
      holdings: [cash("cry", 5)]
    });
    const cashOnly = await overview();
    expect(cashOnly.disclosures).toContain("investment_without_holdings");
    expect(cashOnly.disclosures).not.toContain("crypto_usdt_as_usd");
  });

  it.each([
    ["the last refresh failed", { failedAt: NOW }, true],
    ["the price is current", { failedAt: null }, false]
  ])("discloses an outdated security price only when %s", async (_case, extra, stale) => {
    rateMock.mockResolvedValue(1);
    prismaMock.securityQuote.findMany.mockResolvedValue([
      { symbol: "VOO", exchange: "ARCX", price: dec(10), currency: "USD", quotedAt: NOW, checkedAt: null, marketOpen: false, failureReason: null, ...extra }
    ] as never);
    seed({
      accounts: [account("inv", { type: "investment" })],
      holdings: [holdingRow("inv", "VOO", { kind: "etf", exchange: "ARCX", quoteCurrency: "USD" })]
    });
    const result = await overview();
    expect(result.netWorth).toMatchObject({ total: 10, partial: false });
    expect(result.disclosures.includes("stale_prices")).toBe(stale);
  });

  it("discloses nothing when a manual price overrides a stale quote", async () => {
    rateMock.mockResolvedValue(1);
    prismaMock.securityQuote.findMany.mockResolvedValue([
      { symbol: "VOO", exchange: "ARCX", price: dec(10), currency: "USD", quotedAt: NOW, checkedAt: null, marketOpen: false, failureReason: "unavailable", failedAt: NOW }
    ] as never);
    seed({
      accounts: [account("inv", { type: "investment" })],
      holdings: [holdingRow("inv", "VOO", { kind: "etf", exchange: "ARCX", quoteCurrency: "USD", manualUnitPrice: dec(12), manualPriceCurrency: "USD", manualPricedAt: NOW })]
    });
    const result = await overview();
    expect(result.netWorth).toMatchObject({ total: 12 });
    expect(result.disclosures).not.toContain("stale_prices");
  });

  it.each([
    ["old", 60 * 60_000, true],
    ["fresh", 1_000, false]
  ])("discloses an outdated crypto price for an %s price list", async (_case, age, stale) => {
    // The mocked Binance list was fetched at 11:00.
    vi.useFakeTimers({ now: new Date("2026-11-10T11:00:00Z").getTime() + age });
    rateMock.mockResolvedValue(1);
    vi.mocked(getCryptoUsdtPrice).mockResolvedValue(60000);
    seed({ accounts: [account("cry", { type: "crypto" })], holdings: [holdingRow("cry", "BTC")] });
    const result = await overview();
    expect(result.netWorth).toMatchObject({ total: 60000 });
    expect(result.disclosures.includes("stale_prices")).toBe(stale);
  });

  it("adds no age-based disclosure for a year-old manual price", async () => {
    rateMock.mockResolvedValue(1);
    seed({
      accounts: [account("cry", { type: "crypto" })],
      holdings: [
        holdingRow("cry", "BTC", {
          manualUnitPrice: dec(100),
          manualPriceCurrency: "USD",
          manualPricedAt: new Date("2025-11-01T00:00:00Z")
        })
      ]
    });
    const result = await overview();
    expect(result.netWorth.accounts).toBe(100);
    expect(result.disclosures).toEqual([]);
  });

  it("converts the aggregate into the preferred currency like the account endpoint's value", async () => {
    rateMock.mockImplementation(async (from, to) => (from === "MXN" && to === "USD" ? 0.05 : 1));
    seed({
      accounts: [account("inv", { type: "investment", currency: "MXN" })],
      holdings: [holdingRow("inv", "MXN", { kind: "fiat", quantity: dec(1000) })]
    });
    expect((await overview()).netWorth.accounts).toBe(50);
  });

  it("counts an empty investment as zero while preserving credit-card balance", async () => {
    rateMock.mockResolvedValue(1);
    seed({
      accounts: [account("inv", { type: "investment", initialBalance: dec(70) }), account("card", { type: "credit_card" })],
      transactions: [tx({ accountId: "card", type: "expense", amount: dec(20) })]
    });
    const result = await overview();
    expect(result.netWorth.accounts).toBe(-20);
    expect(result.disclosures).toEqual(["investment_without_holdings"]);
  });
});

describe("savings rate", () => {
  it("computes a positive rate for the previous month", async () => {
    seed({
      transactions: [tx({ type: "income", amount: dec(1000) }), tx({ type: "expense", amount: dec(750) })]
    });
    expect((await overview()).savingsRate).toEqual({
      status: "ok",
      month: "2026-10",
      rate: 25,
      netIncome: 1000,
      netExpenses: 750
    });
  });

  it("returns a negative rate when expenses exceed income", async () => {
    seed({ transactions: [tx({ type: "income", amount: dec(100) }), tx({ type: "expense", amount: dec(150) })] });
    expect((await overview()).savingsRate).toMatchObject({ status: "ok", rate: -50 });
  });

  it("is unavailable for zero income and no_data for an empty month", async () => {
    seed({ transactions: [tx({ type: "expense", amount: dec(10) })] });
    expect((await overview()).savingsRate).toEqual({ status: "unavailable_income", month: "2026-10" });
    seed({ transactions: [] });
    expect((await overview()).savingsRate).toEqual({ status: "no_data", month: "2026-10" });
  });

  it("buckets by the supplied time zone", async () => {
    const lateOctober = tx({ type: "income", amount: dec(100), date: new Date("2026-11-01T03:00:00Z") });
    seed({ transactions: [lateOctober] });
    expect((await getFinancialOverview("user-1", "America/Mexico_City", NOW)).savingsRate).toMatchObject({
      status: "ok",
      month: "2026-10"
    });
    seed({ transactions: [lateOctober] });
    expect((await overview("UTC")).savingsRate).toEqual({ status: "no_data", month: "2026-10" });
  });

  it("falls back to the profile zone when the request names none", async () => {
    const lateOctober = tx({ type: "income", amount: dec(100), date: new Date("2026-11-01T03:00:00Z") });
    seed({ transactions: [lateOctober] });
    prismaMock.user.findUnique.mockResolvedValue({ timeZone: "America/Mexico_City" } as never);
    expect((await getFinancialOverview("user-1", undefined, NOW)).savingsRate).toMatchObject({
      status: "ok",
      month: "2026-10"
    });
    prismaMock.user.findUnique.mockReset();
  });

  it("selects the previous year's December in January", async () => {
    seed({});
    const result = await getFinancialOverview("user-1", "UTC", new Date("2027-01-05T00:00:00Z"));
    expect(result.savingsRate).toEqual({ status: "no_data", month: "2026-12" });
  });

  it("queries only income and expense rows, never transfers", async () => {
    seed({});
    await overview();
    expect(prismaMock.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: "user-1", type: { in: ["income", "expense"] } })
      })
    );
  });

  it("goes unavailable_rate on a missing rate while net worth stays intact", async () => {
    rateMock.mockImplementation(async (from) => {
      if (from === "XXX") throw new Error("no rate");
      return 1;
    });
    seed({
      accounts: [account("a", { initialBalance: dec(10) })],
      transactions: [tx({ type: "income", amount: dec(100), executionCurrency: "XXX" })]
    });
    const result = await overview();
    expect(result.savingsRate).toEqual({ status: "unavailable_rate", month: "2026-10" });
    expect(result.netWorth.total).toBe(10);
  });

  it("reports one metric as error without failing the other", async () => {
    seed({ accounts: [account("a", { initialBalance: dec(10) })] });
    prismaMock.transaction.findMany
      .mockResolvedValueOnce([] as never)
      .mockRejectedValueOnce(new Error("boom") as never);
    const result = await getFinancialOverview("user-1", "UTC", NOW);
    expect(result.netWorth.status).toBe("ok");
    expect(result.savingsRate).toEqual({ status: "error" });
  });
});

describe("disclosures", () => {
  it("is empty when nothing applies", async () => {
    seed({ accounts: [account("a")] });
    expect((await overview()).disclosures).toEqual([]);
  });

  it("flags investment and synced accounts", async () => {
    seed({
      accounts: [
        account("inv", { type: "investment" }),
        account("sync", { providerAccounts: [{ id: "p" }] })
      ]
    });
    expect((await overview()).disclosures).toEqual(
      expect.arrayContaining(["investment_without_holdings", "synced_balances"])
    );
  });

  it("does not disclose a transaction in a currency other than its account's", async () => {
    rateMock.mockResolvedValue(1);
    seed({
      accounts: [account("a")],
      transactions: [
        tx({ accountId: "a", type: "expense", amount: dec(5), executionCurrency: "EUR", accountAmount: dec(5.5), date: new Date("2026-11-02T12:00:00Z") })
      ]
    });
    expect((await overview()).disclosures).toEqual([]);
  });

  it("flags past-month amounts not in the preferred currency", async () => {
    rateMock.mockResolvedValue(2);
    seed({ transactions: [tx({ type: "income", amount: dec(10), executionCurrency: "EUR" })] });
    expect((await overview()).disclosures).toContain("past_month_current_rates");
  });

  it("names a rate-less app-user debt by the live public label, not the stored snapshot", async () => {
    rateMock.mockImplementation(async (from) => {
      if (from === "XXX") throw new Error("no rate");
      return 1;
    });
    seed({
      debts: [
        debt("accepted", 20, "expense", {
          userId: "user-2",
          participantName: "Real Name",
          currency: "XXX",
          user: { id: "user-2", username: "friend", name: "Real Name", identityVisibility: "username_only" }
        })
      ]
    });
    const { netWorth } = await overview();
    expect(netWorth).toMatchObject({ excluded: ["@friend: Dinner"] });
  });
});

describe("holdings-only net worth", () => {
  it.each(["investment", "crypto"])("counts empty %s as zero despite ledger funds", async (type) => {
    seed({ accounts: [account("inv", { type, initialBalance: dec(700) }), account("bank", { initialBalance: dec(100) }), account("card", { type: "credit_card" })], transactions: [tx({ accountId: "inv", type: "income", amount: dec(300) }), tx({ accountId: "card", type: "expense", amount: dec(20) })] });
    const result = await overview();
    expect(result.netWorth).toMatchObject({ total: 80, accounts: 80, partial: false });
    expect(result.disclosures).toContain("investment_without_holdings");
    expect(result.disclosures).not.toContain("investment_recorded_balance");
  });

  it("uses a named asset when disclosing a missing valuation", async () => {
    seed({ accounts: [account("inv", { type: "investment", name: "Investments" })], holdings: [holdingRow("inv", "", { kind: "other", code: null, name: "Art" })] });
    const result = await overview();
    expect(result.netWorth).toMatchObject({ accounts: 0, partial: true, excluded: ["Investments · Art"] });
  });
});
