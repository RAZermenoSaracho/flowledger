import { z } from "zod";
import {
  ACCOUNT_TYPES,
  HOLDING_KINDS,
  MANUALLY_PRICED_HOLDING_KINDS,
  MAX_DAYS_AFTER_CLOSING,
  PAYMENT_DUE_RULES
} from "../constants/index.js";
import {
  currencyCodeSchema,
  currencyFractionDigits,
  decimalAmountSchema,
  exceedsCurrencyPrecision,
  positiveDecimalAmountSchema,
  timeZoneSchema
} from "./common.js";

/** Refusal of `acceptsCrypto: true` on an account that is not, or will not be, an investment account. */
export const ACCEPTS_CRYPTO_TYPE_MESSAGE = "Only investment accounts can set Accepts crypto";

const percentRateSchema = decimalAmountSchema.refine(
  (value) => !value.startsWith("-") && Number(value) <= 1000,
  "Rate must be between 0 and 1000"
);

/** Account fields without create-time defaults, so a partial update never supplies values the caller omitted. */
const accountFields = {
  name: z.string().trim().min(1).max(120),
  type: z.enum(ACCOUNT_TYPES),
  identifier: z.string().trim().max(120).optional().nullable(),
  currency: currencyCodeSchema,
  initialBalance: decimalAmountSchema,
  /** Whether an `investment` account may hold crypto; `true` is rejected for every other type. */
  acceptsCrypto: z.boolean().optional(),
  creditLimit: positiveDecimalAmountSchema.optional().nullable(),
  statementClosingDay: z.number().int().min(1).max(31).optional().nullable(),
  paymentDueRule: z.enum(PAYMENT_DUE_RULES).optional().nullable(),
  paymentDueValue: z.number().int().min(1).optional().nullable(),
  billingTimeZone: timeZoneSchema.optional().nullable(),
  annualInterestRate: percentRateSchema.optional().nullable()
};

/** Flat account fields, kept un-refined so `.shape` stays available (MCP tool inputs). Credit-card fields are only valid for `credit_card` accounts; see {@link refineCreditCardAccount}. */
export const accountBaseSchema = z.object({
  ...accountFields,
  currency: accountFields.currency.default("USD"),
  initialBalance: accountFields.initialBalance.default("0")
});

type CreditCardAccountFields = Partial<
  Pick<
    z.infer<typeof accountBaseSchema>,
    | "type"
    | "creditLimit"
    | "statementClosingDay"
    | "paymentDueRule"
    | "paymentDueValue"
    | "billingTimeZone"
    | "annualInterestRate"
  >
>;

const CARD_ONLY_FIELDS = [
  "creditLimit",
  "statementClosingDay",
  "paymentDueRule",
  "paymentDueValue",
  "billingTimeZone",
  "annualInterestRate"
] as const;

const CYCLE_FIELDS = [
  "statementClosingDay",
  "paymentDueRule",
  "paymentDueValue",
  "billingTimeZone"
] as const;

/**
 * Enforces the credit-card rules on a complete (merged) account object: card fields only on `credit_card`
 * accounts, cycle fields all-or-none, and the due value within its rule's range. Issue paths name the offending field.
 * Used by `accountSchema`; the update flow calls it on the merged stored + patched state.
 */
export function refineCreditCardAccount(
  account: CreditCardAccountFields,
  ctx: z.RefinementCtx
) {
  if (account.type !== "credit_card") {
    for (const field of CARD_ONLY_FIELDS) {
      if (account[field] != null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field],
          message: "Only credit card accounts can set this field"
        });
      }
    }
    return;
  }

  const missing = CYCLE_FIELDS.filter((field) => account[field] == null);
  if (missing.length > 0 && missing.length < CYCLE_FIELDS.length) {
    for (const field of missing) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message:
          "Set the statement closing day, payment due date and billing time zone together, or leave all of them empty"
      });
    }
    return;
  }

  const { paymentDueRule, paymentDueValue, statementClosingDay } = account;
  if (
    paymentDueRule == null ||
    paymentDueValue == null ||
    statementClosingDay == null
  ) {
    return;
  }
  const max =
    paymentDueRule === "day_of_next_month"
      ? statementClosingDay
      : MAX_DAYS_AFTER_CLOSING;
  if (paymentDueValue > max) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["paymentDueValue"],
      message:
        paymentDueRule === "day_of_next_month"
          ? `With a closing day of ${statementClosingDay}, the due day can be at most ${statementClosingDay} so payment is due before the next statement closes. For a due date in the same month as closing, use "days after closing".`
          : `The payment can be due at most ${MAX_DAYS_AFTER_CLOSING} days after closing, so it falls before the next statement closes (February cycles are 28 days).`
    });
  }
}

export const accountSchema = accountBaseSchema
  .superRefine(refineCreditCardAccount)
  .superRefine((account, ctx) => {
    if (account.acceptsCrypto && account.type !== "investment") {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["acceptsCrypto"], message: ACCEPTS_CRYPTO_TYPE_MESSAGE });
    }
  });

const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((value) => {
    const [y, m, d] = value.split("-").map(Number) as [number, number, number];
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }, "Not a valid calendar date");

/** `PUT /accounts/:id` body: every field optional and none defaulted. `goalAmount`/`goalDate` set the account's savings goal; `null` clears. `removeHoldingIds` deletes those holdings in the same transaction. */
export const updateAccountSchema = z
  .object({
    ...accountFields,
    goalAmount: positiveDecimalAmountSchema.nullable(),
    goalDate: calendarDateSchema.nullable(),
    removeHoldingIds: z.array(z.string().min(1)).max(200)
  })
  .partial();

// GET /accounts accepts a single JSON-encoded `query` param (DSQL
// where/sort), same shape and rationale as transactions' query param — see
// apps/api's accounts read.service.ts. This schema only validates that the
// param is present/shaped as a string; the decoded JSON is validated by
// datasieve's own parse/validate pipeline.
export const accountsQueryParamSchema = z.object({
  query: z.string().max(4000).optional()
});

/** Query of `DELETE /accounts/:id`: `confirm=true` explicitly accepts detaching transactions and deleting holdings. */
export const accountDeleteQuerySchema = z.object({
  confirm: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true")
});

/** Query of `GET /accounts/:id/credit-card`: which page of billing periods (newest first) to return. */
export const creditCardBillingQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1)
});

/** Route params of `PATCH /accounts/:id/credit-card/periods/:key`; `key` is the `YYYY-MM` of the period's default closing month. */
export const billingPeriodKeyParamsSchema = z.object({
  id: z.string().min(1),
  key: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Period key must be YYYY-MM")
});

/**
 * Body of `PATCH /accounts/:id/credit-card/periods/:key`: absent field = unchanged, `null` = reset to the card's default.
 * `statementAmount` is the bank-reported amount required to avoid interest (not the minimum payment); `null` returns to the calculated closing debt.
 */
export const updateBillingPeriodSchema = z
  .object({
    closingDate: calendarDateSchema.nullable().optional(),
    dueDate: calendarDateSchema.nullable().optional(),
    statementAmount: decimalAmountSchema
      .refine((value) => !value.startsWith("-"), "Amount must be 0 or more")
      .nullable()
      .optional()
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: "Provide closingDate, dueDate or statementAmount"
  });

export type UpdateBillingPeriodInput = z.infer<typeof updateBillingPeriodSchema>;
export type CreditCardBillingQuery = z.infer<
  typeof creditCardBillingQuerySchema
>;
export type AccountInput = z.infer<typeof accountSchema>;
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;
export type AccountDeleteQuery = z.infer<typeof accountDeleteQuerySchema>;
export type AccountsQueryParam = z.infer<typeof accountsQueryParamSchema>;

export const holdingKindSchema = z.enum(HOLDING_KINDS);

const isoCurrencyCodes = new Set<string>(Intl.supportedValuesOf("currency"));
const cryptoCodePattern = /^[A-Z0-9]{2,10}$/;
const tickerPattern = /^[A-Z0-9][A-Z0-9.-]{0,14}$/;
const micPattern = /^[A-Z0-9]{4}$/;

/** Query of `GET /currencies/securities`: a ticker or name fragment. */
export const securitySearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(20)
});

export type SecuritySearchQuery = z.infer<typeof securitySearchQuerySchema>;

/**
 * One item of a holdings change set. Without `id` it creates a holding and needs `kind` and `quantity`, plus `code` for every
 * kind except `other`, which needs `name` instead and has no code. With `id` it updates only `quantity`, `name`, `unit`
 * and/or the manual valuation (`kind`/`code` are immutable). Per kind:
 * - `crypto`: a 2–10 character code that is not an ISO 4217 fiat code (stablecoins such as USDT are crypto); priced
 *   automatically unless a manual price is set; `manualUnitPrice: null` returns it to automatic pricing.
 * - `fiat`: an ISO 4217 code, valued at par, never a manual price; quantity limited to the currency's minor units.
 * - `stock`/`etf`: a ticker and an optional `name`. With `exchange` (ISO 10383 MIC) and `quoteCurrency`, sent together and
 *   only on create, the holding is provider-linked: priced automatically unless a manual price is set, which `null` clears.
 *   Without them it is manually priced only, like `other`.
 * - `other`: a name and an optional `unit`. Manually priced only, so a create needs a manual price and an update cannot clear
 *   it (the service re-checks updates against the stored holding).
 * Quantities allow at most 18 decimals. `manualPricedAt` may not be in the future. Which kinds an account may hold is
 * enforced by the service against the account type.
 */
export const holdingUpsertSchema = z
  .object({
    id: z.string().min(1).optional(),
    kind: holdingKindSchema.optional(),
    code: z.string().trim().toUpperCase().min(1).max(15).optional(),
    name: z.string().trim().min(1).max(80).nullable().optional(),
    unit: z.string().trim().min(1).max(20).nullable().optional(),
    quantity: positiveDecimalAmountSchema.optional(),
    manualUnitPrice: positiveDecimalAmountSchema.nullable().optional(),
    manualPriceCurrency: currencyCodeSchema.optional(),
    manualPricedAt: z.union([z.string(), z.number()]).pipe(z.coerce.date()).optional(),
    exchange: z.string().trim().toUpperCase().regex(micPattern, "An exchange is a 4-character MIC").optional(),
    quoteCurrency: currencyCodeSchema.optional()
  })
  .superRefine((item, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });

    if (item.id) {
      if (item.kind !== undefined) issue("kind", "The kind of an existing holding cannot change");
      if (item.code !== undefined) issue("code", "The code of an existing holding cannot change");
      if (item.exchange !== undefined) issue("exchange", "The exchange of an existing holding cannot change");
      if (item.quoteCurrency !== undefined) issue("quoteCurrency", "The quote currency of an existing holding cannot change");
    } else {
      if (!item.kind) issue("kind", "Kind is required for a new holding");
      if (!item.quantity) issue("quantity", "Quantity is required for a new holding");
      if (item.kind === "other") {
        if (item.code !== undefined) issue("code", "Other assets have no code; use a name");
        if (!item.name) issue("name", "Name is required for an other asset");
      } else if (item.kind && !item.code) {
        issue("code", "Code is required for a new holding");
      }
      const linked = (item.kind === "stock" || item.kind === "etf") && item.exchange !== undefined;
      if (
        item.kind &&
        (MANUALLY_PRICED_HOLDING_KINDS as readonly string[]).includes(item.kind) &&
        !linked &&
        !item.manualUnitPrice
      ) {
        issue("manualUnitPrice", "This asset type has no automatic price; set a manual unit price");
      }
    }

    if (item.kind === "crypto" && item.code) {
      if (!cryptoCodePattern.test(item.code)) issue("code", "A crypto code has 2–10 letters or digits");
      else if (isoCurrencyCodes.has(item.code)) issue("code", `${item.code} is a fiat currency; add it as Cash`);
    }
    if ((item.kind === "stock" || item.kind === "etf") && item.code && !tickerPattern.test(item.code)) {
      issue("code", "A ticker has up to 15 letters, digits, dots or dashes");
    }
    if (item.kind === "fiat") {
      if (item.code && !isoCurrencyCodes.has(item.code)) issue("code", "Cash must use an ISO 4217 currency code");
      if (item.manualUnitPrice != null) issue("manualUnitPrice", "Cash holdings are valued at par and take no manual price");
    }
    if ((item.exchange !== undefined || item.quoteCurrency !== undefined) && !item.id) {
      if (item.kind !== "stock" && item.kind !== "etf") issue("exchange", "Only stocks and ETFs take an exchange");
      else if (item.exchange === undefined || item.quoteCurrency === undefined) {
        issue(item.exchange === undefined ? "exchange" : "quoteCurrency", "Exchange and quote currency go together");
      } else if (!isoCurrencyCodes.has(item.quoteCurrency)) issue("quoteCurrency", "Quote currency must be an ISO 4217 code");
    }
    if (item.unit != null && item.kind !== undefined && item.kind !== "other") {
      issue("unit", "Only other assets take a unit");
    }
    if (item.quantity && item.code && item.kind === "fiat" && exceedsCurrencyPrecision(item.quantity, item.code)) {
      issue("quantity", `${item.code} allows at most ${currencyFractionDigits(item.code)} decimals`);
    }
    if (item.manualUnitPrice != null && !item.manualPriceCurrency) {
      issue("manualPriceCurrency", "Set the currency of the manual price");
    }
    if (item.manualPricedAt && item.manualPricedAt.getTime() > Date.now()) {
      issue("manualPricedAt", "The valuation date cannot be in the future");
    }
  });

/** Body of `PATCH /accounts/:id/holdings`: an atomic change set. Holdings not mentioned are untouched; `remove` deletes by id. */
export const holdingsChangeSetSchema = z
  .object({
    upsert: z.array(holdingUpsertSchema).max(200).default([]),
    remove: z.array(z.string().min(1)).max(200).default([])
  })
  .refine((body) => body.upsert.length + body.remove.length > 0, "The change set is empty")
  .superRefine((body, ctx) => {
    const seen = new Set<string>();
    body.upsert.forEach(({ id }, index) => {
      if (!id) return;
      if (seen.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["upsert", index, "id"],
          message: "Each holding can be updated only once per change set"
        });
      }
      seen.add(id);
    });
  });

export type HoldingUpsertInput = z.infer<typeof holdingUpsertSchema>;
export type HoldingsChangeSetInput = z.infer<typeof holdingsChangeSetSchema>;
