import { z } from "zod";
import { CATEGORY_TYPES } from "../constants/index.js";
import { currencyCodeSchema, DECIMAL_AMOUNT_PATTERN, timeZoneSchema } from "./common.js";

export const categorySchema = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(CATEGORY_TYPES),
  color: z.string().trim().max(32).optional().nullable()
});

// groupId/scope choose *which* categories are visible at all (an
// authorization boundary — see apps/api's categories read.service.ts);
// `query` is a JSON-encoded DSQL where/sort blob that only ever filters
// within that already-resolved set, same shape and rationale as
// transactions' query param.
export const categoriesQueryParamSchema = z.object({
  groupId: z.string().min(1).optional(),
  scope: z.enum(["all"]).optional(),
  query: z.string().max(4000).optional()
});

const MONTHLY_BUDGET_MESSAGE =
  "Enter the monthly budget as a number greater than 0, without commas or symbols (for example 5000.50)";

/** A positive decimal amount whose message a person can act on. */
export const monthlyBudgetSchema = z
  .string()
  .regex(DECIMAL_AMOUNT_PATTERN, MONTHLY_BUDGET_MESSAGE)
  .refine((value) => !value.startsWith("-") && /[1-9]/.test(value), MONTHLY_BUDGET_MESSAGE);

/** Body of the category update. `monthlyBudget` sets the caller's monthly limit (personal expense categories only) and `null` clears it. */
export const updateCategorySchema = categorySchema
  .partial()
  .extend({
    monthlyBudget: monthlyBudgetSchema.nullable().optional(),
    /** The currency `monthlyBudget` was typed in; a limit is refused when it is no longer the one it would be saved in. */
    monthlyBudgetCurrency: currencyCodeSchema.optional()
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one category field is required"
  );

/** Query of `GET /categories/budgets` and input of the MCP `list_budgets` tool. */
export const categoryBudgetsQuerySchema = z.object({
  timeZone: timeZoneSchema.optional(),
  /** A group's shared budgets instead of the caller's personal ones; the group's own zone then replaces `timeZone`. */
  groupId: z.string().min(1).optional()
});

export type CategoryInput = z.infer<typeof categorySchema>;
export type CategoriesQueryParam = z.infer<typeof categoriesQueryParamSchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
