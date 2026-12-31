import { z } from "zod";
import type { HoldingKind, RateNotes } from "../types/index.js";
import { currencyCodeSchema, optionalDateStringSchema, timeZoneSchema } from "./common.js";

const optionalIdArraySchema = z
  .preprocess(
    (value) => {
      if (value === undefined) return undefined;
      return Array.isArray(value) ? value : [value];
    },
    z.array(z.string().min(1)).optional()
  )
  .transform((value) => value?.filter(Boolean))
  .optional();

export const reportFiltersSchema = z.object({
  dateFrom: optionalDateStringSchema,
  dateTo: optionalDateStringSchema,
  timeZone: timeZoneSchema.optional(),
  groupIds: optionalIdArraySchema,
  categoryIds: optionalIdArraySchema,
  groupId: z.string().min(1).optional(),
  categoryId: z.string().min(1).optional(),
  currency: currencyCodeSchema.optional(),
  amountMode: z.enum(["net", "gross"]).optional()
});

export type ReportFilters = z.infer<typeof reportFiltersSchema>;

/**
 * Query for `GET /reports/category-records`: the report filters, with `categoryId` naming the category explained
 * (omitted: Uncategorized) and `limit` capping the rows returned per line. `recordType` picks the expense (default) or
 * income figure; `scope: "group"` explains a group budget figure for the whole group, in the group's own month and
 * currency: the category's with `categoryId`, else all of `groupId`'s spending, or with `outsideBudgets` what no counted
 * limit covers (the other filters are ignored).
 */
export const categoryRecordsQuerySchema = reportFiltersSchema.extend({
  recordType: z.enum(["expense", "income"]).optional(),
  scope: z.enum(["group"]).optional(),
  outsideBudgets: z.enum(["true"]).optional(),
  limit: z.coerce.number().int().min(1).max(10000).optional()
});

export type CategoryRecordsQuery = z.infer<typeof categoryRecordsQuerySchema>;

/** Query of `GET /accounts/:id/breakdown`: `limit` caps the rows per line. */
export const accountBreakdownQuerySchema = categoryRecordsQuerySchema.pick({ limit: true });
export type AccountBreakdownQuery = z.infer<typeof accountBreakdownQuerySchema>;

/** Query for `GET /reports/financial-overview`: only the IANA time zone used to pick the last complete month. */
export const financialOverviewQuerySchema = z.object({
  timeZone: timeZoneSchema.optional()
});

export type FinancialOverviewQuery = z.infer<typeof financialOverviewQuerySchema>;

/** Codes for the caveats the overview discloses; a code is present only when it applies. */
export const financialOverviewDisclosureSchema = z.enum([
  "archived_balance_excluded",
  "rates_missing",
  "past_month_current_rates",
  "investment_recorded_balance",
  "investment_without_holdings",
  "negative_account_cash",
  "synced_balances",
  "crypto_usdt_as_usd",
  "stale_prices",
  "deleted_account_currency_unknown"
]);

export type FinancialOverviewDisclosure = z.infer<typeof financialOverviewDisclosureSchema>;

/** Net worth in the response currency: the total, its three components, items left out for a missing rate, and the count of proposed shares not counted. `status: "error"` means only this metric failed. */
export const financialOverviewNetWorthSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    total: z.number(),
    accounts: z.number(),
    owedToMe: z.number(),
    iOwe: z.number(),
    partial: z.boolean(),
    excluded: z.array(z.string()),
    awaitingAcceptance: z.number().int().nonnegative(),
    pricesAsOf: z.string().optional()
  }),
  z.object({ status: z.literal("error") })
]);

/** Savings rate for `month` (`YYYY-MM`): `rate` is a percentage and only present when `status` is `ok`. */
export const financialOverviewSavingsRateSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    month: z.string(),
    rate: z.number(),
    netIncome: z.number(),
    netExpenses: z.number()
  }),
  z.object({
    status: z.enum(["no_data", "unavailable_income", "unavailable_rate"]),
    month: z.string()
  }),
  z.object({ status: z.literal("error") })
]);

/** Response of `GET /reports/financial-overview`. */
export const financialOverviewResponseSchema = z.object({
  currency: z.string(),
  netWorth: financialOverviewNetWorthSchema,
  savingsRate: financialOverviewSavingsRateSchema,
  disclosures: z.array(financialOverviewDisclosureSchema)
});

export type FinancialOverview = z.infer<typeof financialOverviewResponseSchema>;

/** Query for `GET /reports/asset-allocation`: holdings are current values, so only the report currency applies. */
export const assetAllocationQuerySchema = reportFiltersSchema.pick({ currency: true });

/** Parsed query of the asset allocation report; without `currency` the preferred one applies. */
export type AssetAllocationQuery = z.infer<typeof assetAllocationQuerySchema>;

/**
 * Response of `GET /reports/asset-allocation`: investment and crypto cash (under `fiat`) and holdings, current estimate.
 * `negativeCash` names accounts whose negative cash is left out of the rows (`partial` is then true). `excluded` names
 * holdings or accounts left out (`partial` is then true); `stale` names counted holdings or accounts that use a price that
 * is not current, with its time;
 * `oldestPriceAt` is when the oldest price in the total was stored or entered, `null` when only cash is counted.
 */
export type AssetAllocationReport = {
  currency: string;
  total: number;
  partial: boolean;
  rows: { kind: HoldingKind; value: number; percent: number }[];
  excluded: string[];
  negativeCash: string[];
  stale: { name: string; asOf: string | null }[];
  accountsWithoutHoldings: string[];
  oldestPriceAt: string | null;
};

/** Query for `GET /reports/recurring-expenses`: the report currency and the zone that defines local days. */
export const recurringExpensesQuerySchema = reportFiltersSchema.pick({ currency: true, timeZone: true });

export type RecurringExpensesQuery = z.infer<typeof recurringExpensesQuerySchema>;

/**
 * Response of `GET /reports/recurring-expenses`: an estimate from history. Item `amount` is the latest charge in the
 * item's currency, as the user's personal net expense (see `docs/domains/reports.md`); `monthlyEstimate` sums the items with `inEstimate` in `currency`. `truncated` means older history
 * was not read; `partial` means `truncated` or an item without an exchange rate. `excluded`, `disclosures` and `pricesAsOf`
 * are the conversion notes of the estimate (see {@link RateNotes}).
 */
export type RecurringExpensesReport = RateNotes & {
  currency: string;
  monthlyEstimate: number;
  truncated: boolean;
  items: {
    name: string;
    category: string | null;
    currency: string;
    amount: number;
    occurrences: number;
    lastDate: string;
    inEstimate: boolean;
  }[];
};
