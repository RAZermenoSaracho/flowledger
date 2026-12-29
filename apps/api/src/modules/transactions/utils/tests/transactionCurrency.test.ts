import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDisplayRate } from "../../../currencies/services/read.service.js";
import { resolveTransactionCurrencyFields, revalueForAmount } from "../transactionCurrency.js";

vi.mock("../../../currencies/services/read.service.js", () => ({
  getDisplayRate: vi.fn()
}));

const getDisplayRateMock = vi.mocked(getDisplayRate);
const current = (rate: number) => ({ rate, stale: false, asOf: null });

describe("resolveTransactionCurrencyFields", () => {
  beforeEach(() => {
    getDisplayRateMock.mockReset();
  });

  it("values a decimal-string amount for the preferred currency", async () => {
    getDisplayRateMock.mockResolvedValue(current(17));

    const result = await resolveTransactionCurrencyFields({
      executionCurrency: "USD",
      amount: "100.5",
      preferredCurrency: "MXN"
    });

    expect(result.amountInPreferredCurrency).toEqual(new Prisma.Decimal("1708.5"));
  });

  it("normalizes currency codes to uppercase and converts using preferredCurrency", async () => {
    getDisplayRateMock.mockResolvedValue(current(2));

    const result = await resolveTransactionCurrencyFields({
      executionCurrency: "usd",
      amount: 100,
      preferredCurrency: "mxn"
    });

    expect(getDisplayRateMock).toHaveBeenCalledWith("USD", "MXN");
    expect(result).toEqual({
      executionCurrency: "USD",
      exchangeRate: 2,
      amountInPreferredCurrency: new Prisma.Decimal("200"),
      valueCurrency: "MXN"
    });
  });

  it("falls back to executionCurrency when preferredCurrency is null", async () => {
    getDisplayRateMock.mockResolvedValue(current(1));

    const result = await resolveTransactionCurrencyFields({
      executionCurrency: "usd",
      amount: 50,
      preferredCurrency: null
    });

    expect(getDisplayRateMock).toHaveBeenCalledWith("USD", "USD");
    expect(result.amountInPreferredCurrency).toEqual(new Prisma.Decimal("50"));
  });

  it("rounds the converted amount to 2 decimals", async () => {
    getDisplayRateMock.mockResolvedValue(current(17.123456));

    const result = await resolveTransactionCurrencyFields({
      executionCurrency: "usd",
      amount: 10,
      preferredCurrency: "mxn"
    });

    expect(result.amountInPreferredCurrency).toEqual(new Prisma.Decimal("171.23"));
  });

  it.each([
    ["there is no rate", null],
    ["the price is outdated", { rate: 60000, stale: true, asOf: null }]
  ])("leaves the value empty, never zero or old, when %s", async (_, found) => {
    getDisplayRateMock.mockResolvedValue(found);

    expect(await resolveTransactionCurrencyFields({ executionCurrency: "BTC", amount: 1, preferredCurrency: "USD" })).toEqual({
      executionCurrency: "BTC",
      exchangeRate: null,
      amountInPreferredCurrency: null,
      valueCurrency: null
    });
  });

  it("takes a value entered by hand and derives the rate, without a price lookup", async () => {
    const result = await resolveTransactionCurrencyFields({
      executionCurrency: "XMR",
      amount: "2",
      preferredCurrency: "USD",
      amountInPreferredCurrency: "300.50"
    });

    expect(result.amountInPreferredCurrency).toEqual(new Prisma.Decimal("300.5"));
    expect(result.exchangeRate).toEqual(new Prisma.Decimal("150.25"));
    expect(getDisplayRateMock).not.toHaveBeenCalled();
  });

  it.each([
    ["more decimals than the currency has", "BTC", "1.005"],
    ["a value that differs from the amount in the same currency", "USD", "5"]
  ])("rejects %s", async (_, executionCurrency, amountInPreferredCurrency) => {
    await expect(
      resolveTransactionCurrencyFields({ executionCurrency, amount: "1", preferredCurrency: "USD", amountInPreferredCurrency })
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it.each([
    ["a positive value for a negative amount", "-2", "300"],
    ["a negative value for a positive amount", "2", "-300"],
    ["a rate too large for the column", "0.000000000000000001", "1000"],
    ["a rate that would round to zero", "99999999999999999999", "0.01"]
  ])("answers 400 on the field for %s", async (_, amount, amountInPreferredCurrency) => {
    await expect(
      resolveTransactionCurrencyFields({ executionCurrency: "BTC", amount, preferredCurrency: "USD", amountInPreferredCurrency })
    ).rejects.toMatchObject({ statusCode: 400, details: { issues: { fieldErrors: { amountInPreferredCurrency: expect.anything() } } } });
  });

  it("accepts a zero value and a negative value for a negative amount", async () => {
    const entered = (amount: string, amountInPreferredCurrency: string) =>
      resolveTransactionCurrencyFields({ executionCurrency: "BTC", amount, preferredCurrency: "USD", amountInPreferredCurrency });

    expect((await entered("-2", "-300")).exchangeRate).toEqual(new Prisma.Decimal("150"));
    expect((await entered("-2", "0")).amountInPreferredCurrency).toEqual(new Prisma.Decimal("0"));
  });
});

describe("revalueForAmount", () => {
  it("does not round a value of unknown currency to the preferred currency's digits", () => {
    const fields = revalueForAmount(
      { executionCurrency: "USD", exchangeRate: new Prisma.Decimal("18.53"), valueCurrency: null, amountInPreferredCurrency: new Prisma.Decimal("185.3") },
      "11",
      "JPY"
    );

    expect(fields.amountInPreferredCurrency?.toString()).toBe("203.83");
    expect(fields.valueCurrency).toBeNull();
  });
});
