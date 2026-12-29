import { describe, expect, it } from "vitest";
import { allowedHoldingKinds } from "../../constants/index.js";
import { z } from "zod";
import {
  accountDeleteQuerySchema,
  accountSchema,
  creditCardBillingQuerySchema,
  billingPeriodKeyParamsSchema,
  updateBillingPeriodSchema,
  accountBaseSchema,
  accountsQueryParamSchema,
  holdingsChangeSetSchema,
  holdingUpsertSchema,
  securitySearchQuerySchema,
  refineCreditCardAccount,
  updateAccountSchema
} from "../accounts.js";

describe("accountSchema", () => {
  const valid = { name: "Checking", type: "checking" as const };

  it("accepts a minimal valid account, defaulting currency and initialBalance", () => {
    const result = accountSchema.parse(valid);
    expect(result).toEqual({
      name: "Checking",
      type: "checking",
      currency: "USD",
      initialBalance: "0"
    });
  });

  it("rejects an empty name", () => {
    expect(accountSchema.safeParse({ ...valid, name: "" }).success).toBe(false);
  });

  it("rejects an unknown account type", () => {
    expect(
      accountSchema.safeParse({ ...valid, type: "bitcoin_wallet" }).success
    ).toBe(false);
  });

  it("keeps a decimal-string initialBalance unchanged", () => {
    expect(
      accountSchema.parse({ ...valid, initialBalance: "150.5" })
    ).toMatchObject({ initialBalance: "150.5" });
  });

  it("rejects a numeric initialBalance", () => {
    expect(
      accountSchema.safeParse({ ...valid, initialBalance: 150.5 }).success
    ).toBe(false);
  });

  it("accepts a null identifier", () => {
    expect(
      accountSchema.safeParse({ ...valid, identifier: null }).success
    ).toBe(true);
  });
});

describe("updateAccountSchema", () => {
  it("accepts a partial update with a single field", () => {
    expect(updateAccountSchema.safeParse({ name: "Renamed" }).success).toBe(
      true
    );
  });

  it("accepts an empty object (all fields optional)", () => {
    expect(updateAccountSchema.safeParse({}).success).toBe(true);
  });
});

describe("accountsQueryParamSchema", () => {
  it("accepts an empty object", () => {
    expect(accountsQueryParamSchema.safeParse({}).success).toBe(true);
  });

  it("accepts a query string", () => {
    expect(accountsQueryParamSchema.safeParse({ query: "{}" }).success).toBe(
      true
    );
  });

  it("rejects a query string over 4000 characters", () => {
    expect(
      accountsQueryParamSchema.safeParse({ query: "a".repeat(4001) }).success
    ).toBe(false);
  });
});

describe("accountSchema credit-card fields", () => {
  const card = {
    name: "Visa",
    type: "credit_card" as const,
    creditLimit: "50000",
    statementClosingDay: 20,
    paymentDueRule: "day_of_next_month" as const,
    paymentDueValue: 10,
    billingTimeZone: "America/Mexico_City",
    annualInterestRate: "45.5"
  };
  const issuePaths = (input: unknown) => {
    const result = accountSchema.safeParse(input);
    return result.success
      ? []
      : result.error.issues.map((i) => i.path.join("."));
  };

  it("accepts a fully configured card and a card with no cycle", () => {
    expect(accountSchema.safeParse(card).success).toBe(true);
    expect(
      accountSchema.safeParse({ name: "Visa", type: "credit_card" }).success
    ).toBe(true);
  });

  it("rejects card fields on a non-card account, naming the field", () => {
    expect(issuePaths({ ...card, type: "checking" })).toContain("creditLimit");
    expect(
      issuePaths({ name: "C", type: "cash", billingTimeZone: "UTC" })
    ).toEqual(["billingTimeZone"]);
  });

  it("rejects a partial cycle", () => {
    expect(issuePaths({ ...card, billingTimeZone: undefined })).toEqual([
      "billingTimeZone"
    ]);
  });

  it("rejects a due day after the closing day, and days_after_closing above 28", () => {
    expect(issuePaths({ ...card, paymentDueValue: 25 })).toEqual([
      "paymentDueValue"
    ]);
    expect(
      issuePaths({
        ...card,
        paymentDueRule: "days_after_closing",
        paymentDueValue: 35
      })
    ).toEqual(["paymentDueValue"]);
    expect(
      accountSchema.safeParse({
        ...card,
        paymentDueRule: "days_after_closing",
        paymentDueValue: 25
      }).success
    ).toBe(true);
  });

  const messageAt = (input: unknown, path: string) => {
    const result = accountSchema.safeParse(input);
    return result.success
      ? undefined
      : result.error.issues.find((i) => i.path.join(".") === path)?.message;
  };

  it("accepts a fixed due day equal to the closing day and rejects one above it", () => {
    expect(
      accountSchema.safeParse({ ...card, paymentDueValue: 20 }).success
    ).toBe(true);
    expect(
      messageAt({ ...card, paymentDueValue: 21 }, "paymentDueValue")
    ).toMatch(/With a closing day of 20, the due day can be at most 20/);
  });

  it("accepts 28 days after closing and rejects 29 with the day-limit message", () => {
    const rule = { ...card, paymentDueRule: "days_after_closing" as const };
    expect(
      accountSchema.safeParse({ ...rule, paymentDueValue: 28 }).success
    ).toBe(true);
    expect(
      messageAt({ ...rule, paymentDueValue: 29 }, "paymentDueValue")
    ).toMatch(/at most 28 days after closing/);
  });

  it("explains that the cycle fields are all-or-none", () => {
    expect(
      messageAt({ ...card, billingTimeZone: undefined }, "billingTimeZone")
    ).toMatch(/together, or leave all of them empty/);
  });

  it("rejects a bad time zone, out-of-range closing day and rate", () => {
    expect(issuePaths({ ...card, billingTimeZone: "Mars/Base" })).toContain(
      "billingTimeZone"
    );
    expect(issuePaths({ ...card, statementClosingDay: 32 })).toContain(
      "statementClosingDay"
    );
    expect(issuePaths({ ...card, annualInterestRate: "1001" })).toContain(
      "annualInterestRate"
    );
  });

  it("keeps the flat base shape for MCP and a partial update schema", () => {
    expect(Object.keys(accountBaseSchema.shape)).toContain("creditLimit");
    expect(updateAccountSchema.safeParse({ creditLimit: "10" }).success).toBe(
      true
    );
  });

  it("refineCreditCardAccount validates a merged object", () => {
    const schema = z
      .object({})
      .passthrough()
      .superRefine(refineCreditCardAccount);
    expect(
      schema.safeParse({ type: "savings", creditLimit: "5" }).success
    ).toBe(false);
  });
});

describe("creditCardBillingQuerySchema", () => {
  it("defaults page to 1 and rejects 0", () => {
    expect(creditCardBillingQuerySchema.parse({}).page).toBe(1);
    expect(creditCardBillingQuerySchema.parse({ page: "3" }).page).toBe(3);
    expect(creditCardBillingQuerySchema.safeParse({ page: "0" }).success).toBe(
      false
    );
  });
});

describe("updateBillingPeriodSchema", () => {
  it("accepts dates, nulls and a single field", () => {
    expect(updateBillingPeriodSchema.safeParse({ closingDate: "2026-11-23", dueDate: null }).success).toBe(true);
    expect(updateBillingPeriodSchema.safeParse({ dueDate: "2026-12-18" }).success).toBe(true);
    expect(updateBillingPeriodSchema.safeParse({ closingDate: null }).success).toBe(true);
  });

  it("rejects an empty body, malformed and impossible dates", () => {
    expect(updateBillingPeriodSchema.safeParse({}).success).toBe(false);
    expect(updateBillingPeriodSchema.safeParse({ closingDate: "23/11/2026" }).success).toBe(false);
    expect(updateBillingPeriodSchema.safeParse({ closingDate: "2026-02-30" }).success).toBe(false);
    expect(updateBillingPeriodSchema.safeParse({ dueDate: "2026-13-01" }).success).toBe(false);
  });

  it("accepts leap day only in leap years", () => {
    expect(updateBillingPeriodSchema.safeParse({ closingDate: "2028-02-29" }).success).toBe(true);
    expect(updateBillingPeriodSchema.safeParse({ closingDate: "2027-02-29" }).success).toBe(false);
  });
});

describe("updateBillingPeriodSchema statementAmount", () => {
  it.each(["0", "10000", "10000.50", null])("accepts %s", (statementAmount) => {
    expect(updateBillingPeriodSchema.safeParse({ statementAmount }).success).toBe(true);
  });

  it.each(["-1", "-0", "abc", "1e3", "1,000", "", 10000])("rejects %s", (statementAmount) => {
    expect(updateBillingPeriodSchema.safeParse({ statementAmount }).success).toBe(false);
  });

  it("still needs at least one field", () => {
    expect(updateBillingPeriodSchema.safeParse({}).success).toBe(false);
  });
});

describe("billingPeriodKeyParamsSchema", () => {
  it("accepts YYYY-MM keys and rejects others", () => {
    expect(billingPeriodKeyParamsSchema.safeParse({ id: "a", key: "2026-11" }).success).toBe(true);
    expect(billingPeriodKeyParamsSchema.safeParse({ id: "a", key: "2026-13" }).success).toBe(false);
    expect(billingPeriodKeyParamsSchema.safeParse({ id: "a", key: "2026-1" }).success).toBe(false);
  });
});

describe("holdingUpsertSchema", () => {
  const create = { kind: "crypto", code: "btc", quantity: "0.5" };

  it("accepts a valid create (upper-casing the code) and a valid update", () => {
    const created = holdingUpsertSchema.safeParse(create);
    expect(created.success && created.data.code).toBe("BTC");
    expect(holdingUpsertSchema.safeParse({ id: "h1", quantity: "2" }).success).toBe(true);
    expect(
      holdingUpsertSchema.safeParse({ id: "h1", manualUnitPrice: "55000", manualPriceCurrency: "USD" }).success
    ).toBe(true);
    expect(holdingUpsertSchema.safeParse({ id: "h1", manualUnitPrice: null }).success).toBe(true);
  });

  it("requires kind, code and quantity on a create", () => {
    expect(holdingUpsertSchema.safeParse({ code: "BTC", quantity: "1" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ kind: "crypto", quantity: "1" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ kind: "crypto", code: "BTC" }).success).toBe(false);
  });

  it("rejects kind or code on an update", () => {
    expect(holdingUpsertSchema.safeParse({ id: "h1", kind: "crypto" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ id: "h1", code: "ETH" }).success).toBe(false);
  });

  it("requires an ISO 4217 code for fiat", () => {
    expect(holdingUpsertSchema.safeParse({ kind: "fiat", code: "USD", quantity: "5" }).success).toBe(true);
    expect(holdingUpsertSchema.safeParse({ kind: "fiat", code: "BTC", quantity: "5" }).success).toBe(false);
  });

  it("limits fiat to the currency's minor units and crypto to 18 decimals", () => {
    expect(holdingUpsertSchema.safeParse({ kind: "fiat", code: "USD", quantity: "10.005" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ kind: "fiat", code: "USD", quantity: "10.01" }).success).toBe(true);
    expect(holdingUpsertSchema.safeParse({ kind: "fiat", code: "JPY", quantity: "10.5" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ ...create, quantity: "1.123456789012345678" }).success).toBe(true);
    expect(holdingUpsertSchema.safeParse({ ...create, quantity: "1.1234567890123456789" }).success).toBe(false);
  });

  it("rejects zero, negative and numeric quantities", () => {
    for (const quantity of ["0", "-1", 1]) {
      expect(holdingUpsertSchema.safeParse({ ...create, quantity }).success).toBe(false);
    }
  });

  it("rejects a manual price on fiat and a price without its currency", () => {
    expect(
      holdingUpsertSchema.safeParse({ kind: "fiat", code: "USD", quantity: "1", manualUnitPrice: "2", manualPriceCurrency: "USD" }).success
    ).toBe(false);
    expect(holdingUpsertSchema.safeParse({ ...create, manualUnitPrice: "2" }).success).toBe(false);
  });

  it("rejects a future manualPricedAt but accepts a past one", () => {
    const price = { ...create, manualUnitPrice: "2", manualPriceCurrency: "USD" };
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect(holdingUpsertSchema.safeParse({ ...price, manualPricedAt: future }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ ...price, manualPricedAt: "2020-01-01T00:00:00Z" }).success).toBe(true);
  });
});

describe("holdingsChangeSetSchema", () => {
  it("rejects a holding updated twice in one change set, naming the second id", () => {
    const result = holdingsChangeSetSchema.safeParse({
      upsert: [
        { id: "h1", manualUnitPrice: null },
        { id: "h1", manualPricedAt: "2026-01-01T00:00:00Z" }
      ]
    });
    expect(result.error?.issues).toMatchObject([
      { path: ["upsert", 1, "id"], message: "Each holding can be updated only once per change set" }
    ]);
  });

  it("defaults the missing side to an empty list and rejects an empty change set", () => {
    const parsed = holdingsChangeSetSchema.safeParse({ remove: ["h1"] });
    expect(parsed.success && parsed.data).toEqual({ upsert: [], remove: ["h1"] });
    expect(holdingsChangeSetSchema.safeParse({}).success).toBe(false);
    expect(holdingsChangeSetSchema.safeParse({ upsert: [], remove: [] }).success).toBe(false);
  });

  it("rejects the whole change set when one item is invalid", () => {
    expect(
      holdingsChangeSetSchema.safeParse({
        upsert: [{ id: "h1", quantity: "1" }, { kind: "fiat", code: "USD", quantity: "1.001" }]
      }).success
    ).toBe(false);
  });
});

describe("revised holding instruments", () => {
  const price = { quantity: "1", manualUnitPrice: "10", manualPriceCurrency: "USD" };
  it("requires an other name and forbids its code", () => {
    expect(holdingUpsertSchema.safeParse({ ...price, kind: "other" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ ...price, kind: "other", name: "Gold", code: "XAU" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ ...price, kind: "other", name: "Gold", unit: "oz" }).success).toBe(true);
  });
  it("rejects fiat codes as crypto and accepts USDT", () => {
    expect(holdingUpsertSchema.safeParse({ kind: "crypto", code: "USD", quantity: "1" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ kind: "crypto", code: "USDT", quantity: "1" }).success).toBe(true);
  });
  it.each(["stock", "etf"])("validates %s tickers and requires a manual price", (kind) => {
    expect(holdingUpsertSchema.safeParse({ ...price, kind, code: "BRK.B" }).success).toBe(true);
    expect(holdingUpsertSchema.safeParse({ ...price, kind, code: "BAD/TICKER" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ quantity: "1", kind, code: "AAPL" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ ...price, kind, code: "AAPL", unit: "shares" }).success).toBe(false);
  });
});

describe("provider-linked securities", () => {
  const linked = { kind: "stock", code: "AAPL", exchange: "XNGS", quoteCurrency: "USD", quantity: "10" };

  it("accepts a linked stock or ETF without a manual price, with a name", () => {
    expect(holdingUpsertSchema.safeParse({ ...linked, name: "Apple Inc." }).success).toBe(true);
    expect(holdingUpsertSchema.safeParse({ ...linked, kind: "etf", code: "SPY" }).success).toBe(true);
  });

  it("normalizes the exchange to upper case and still requires a price when unlinked", () => {
    expect(holdingUpsertSchema.parse({ ...linked, exchange: "xngs" }).exchange).toBe("XNGS");
    expect(holdingUpsertSchema.safeParse({ kind: "stock", code: "AAPL", quantity: "1" }).success).toBe(false);
  });

  it("rejects a malformed MIC or quote currency", () => {
    expect(holdingUpsertSchema.safeParse({ ...linked, exchange: "NASDAQ" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ ...linked, quoteCurrency: "ZZZ" }).success).toBe(false);
  });

  it("requires exchange and quoteCurrency together", () => {
    expect(holdingUpsertSchema.safeParse({ ...linked, quoteCurrency: undefined, manualUnitPrice: "1", manualPriceCurrency: "USD" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ ...linked, exchange: undefined, manualUnitPrice: "1", manualPriceCurrency: "USD" }).success).toBe(false);
  });

  it.each(["crypto", "fiat", "other"])("rejects listing fields on %s", (kind) => {
    const base = kind === "fiat" ? { code: "USD" } : kind === "crypto" ? { code: "BTC" } : { name: "Gold", manualUnitPrice: "1", manualPriceCurrency: "USD" };
    expect(holdingUpsertSchema.safeParse({ kind, quantity: "1", exchange: "XNGS", quoteCurrency: "USD", ...base }).success).toBe(false);
  });

  it("makes listing fields immutable on update", () => {
    expect(holdingUpsertSchema.safeParse({ id: "h1", exchange: "XNGS" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ id: "h1", quoteCurrency: "USD" }).success).toBe(false);
    expect(holdingUpsertSchema.safeParse({ id: "h1", manualUnitPrice: null }).success).toBe(true);
  });
});

describe("securitySearchQuerySchema", () => {
  it("trims and accepts 1-20 characters", () => {
    expect(securitySearchQuerySchema.parse({ q: "  AAPL " })).toEqual({ q: "AAPL" });
    expect(securitySearchQuerySchema.safeParse({ q: "x".repeat(20) }).success).toBe(true);
  });

  it("rejects empty, blank and longer queries", () => {
    for (const q of ["", "   ", "x".repeat(21)]) expect(securitySearchQuerySchema.safeParse({ q }).success).toBe(false);
    expect(securitySearchQuerySchema.safeParse({}).success).toBe(false);
  });
});

describe("accountDeleteQuerySchema", () => {
  it("defaults confirm to false and parses the string flag", () => {
    expect(accountDeleteQuerySchema.parse({})).toEqual({ confirm: false });
    expect(accountDeleteQuerySchema.parse({ confirm: "true" })).toEqual({ confirm: true });
    expect(accountDeleteQuerySchema.parse({ confirm: "false" })).toEqual({ confirm: false });
  });

  it("rejects other values", () => {
    expect(accountDeleteQuerySchema.safeParse({ confirm: "yes" }).success).toBe(false);
  });
});

describe("updateAccountSchema savings goal", () => {
  it("accepts a positive amount with a calendar date, and null for both", () => {
    expect(updateAccountSchema.parse({ goalAmount: "1000.50", goalDate: "2027-02-28" })).toEqual({ goalAmount: "1000.50", goalDate: "2027-02-28" });
    expect(updateAccountSchema.parse({ goalAmount: null, goalDate: null })).toEqual({ goalAmount: null, goalDate: null });
  });

  it.each([{ goalAmount: "0" }, { goalAmount: "-1" }, { goalAmount: 10 }, { goalDate: "2027-02-30" }, { goalDate: "2027-02-28T00:00:00Z" }])(
    "rejects %j",
    (body) => {
      expect(updateAccountSchema.safeParse(body).success).toBe(false);
    }
  );

  it("does not add a goal at account creation", () => {
    expect(accountSchema.parse({ name: "a", type: "savings", goalAmount: "5" })).not.toHaveProperty("goalAmount");
  });
});

describe("accepted holding kinds", () => {
  it.each([
    ["investment", false, ["fiat", "stock", "etf", "other"]],
    ["investment", true, ["crypto", "fiat", "stock", "etf", "other"]],
    ["crypto", false, ["crypto", "fiat"]],
    ["crypto", true, ["crypto", "fiat"]],
    ["checking", true, []],
    ["savings", false, []],
    ["cash", false, []],
    ["credit_card", false, []]
  ] as const)("%s with acceptsCrypto=%s", (type, acceptsCrypto, kinds) => {
    expect(allowedHoldingKinds({ type, acceptsCrypto })).toEqual(kinds);
  });

  it("accepts acceptsCrypto on create only for investment accounts, and defaults nothing", () => {
    expect(accountSchema.safeParse({ name: "A", type: "investment", acceptsCrypto: true }).success).toBe(true);
    expect(accountSchema.safeParse({ name: "A", type: "checking", acceptsCrypto: false }).success).toBe(true);
    const refused = accountSchema.safeParse({ name: "A", type: "checking", acceptsCrypto: true });
    expect(refused.error?.flatten().fieldErrors.acceptsCrypto).toHaveLength(1);
    expect(accountSchema.parse({ name: "A", type: "investment" }).acceptsCrypto).toBeUndefined();
    expect(updateAccountSchema.parse({})).toEqual({});
    expect(updateAccountSchema.parse({ acceptsCrypto: false })).toEqual({ acceptsCrypto: false });
  });
});
