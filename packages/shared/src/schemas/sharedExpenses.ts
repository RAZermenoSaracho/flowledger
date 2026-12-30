import { z } from "zod";
import { PARTICIPANT_STATUSES, SHARED_EXPENSE_STATUSES } from "../constants/index.js";
import { confirmSchema, idSchema, nonNegativeDecimalAmountSchema, positiveDecimalAmountSchema } from "./common.js";

/** Route params of `DELETE /shared-expenses/:id`: the shared expense id. */
export const sharedExpenseParamsSchema = z.object({ id: idSchema });

export const sharedExpenseParticipantSchema = z.object({
  id: z.string().min(1).optional(),
  userId: z.string().min(1).optional().nullable(),
  participantName: z.string().trim().min(1).max(120),
  shareAmount: positiveDecimalAmountSchema,
  /** Read only for a manual participant on update (the owner corrects what was paid); ignored for app users. */
  paidAmount: nonNegativeDecimalAmountSchema.optional(),
  status: z.enum(PARTICIPANT_STATUSES).default("pending")
});

const sharedExpenseStatusSchema = z.enum(SHARED_EXPENSE_STATUSES);

export const sharedExpenseSchema = z.object({
  transactionId: z.string().min(1),
  title: z.string().trim().min(1).max(160),
  status: sharedExpenseStatusSchema.default("open"),
  participants: z.array(sharedExpenseParticipantSchema).min(1).optional()
});

/** Update body of a shared expense: every field optional and none defaulted. */
export const updateSharedExpenseSchema = z.object({
  transactionId: z.string().min(1),
  title: z.string().trim().min(1).max(160),
  status: sharedExpenseStatusSchema
}).partial().extend({
  participants: z.array(sharedExpenseParticipantSchema).optional(),
  confirm: confirmSchema
});

/** Query of `DELETE /shared-expenses/:id`. */
export const deleteSharedExpenseQuerySchema = z.object({ confirm: confirmSchema });

/** Body of `POST /shared-expenses/:id/accept|reject`: `participantId` targets one allocation; omitted, every proposed allocation of the caller on that expense. */
export const respondSharedExpenseSchema = z.object({ participantId: z.string().min(1).optional() }).strict().default({});

/** Body of `POST /shared-expenses/:id/accept`: {@link respondSharedExpenseSchema} plus the caller's own category for the accepted share (of the record's type); null clears it; omitted, an earlier choice is kept (none, uncategorized). On an accepted share it only changes the category. */
export const acceptSharedExpenseSchema = z
  .object({ participantId: z.string().min(1).optional(), categoryId: z.string().min(1).nullable().optional() })
  .strict()
  .default({});

// GET /shared-expenses accepts a single JSON-encoded `query` param (DSQL
// where/sort), same shape and rationale as transactions'/accounts' query
// param — see apps/api's shared-expenses read.service.ts.
export const sharedExpensesQueryParamSchema = z.object({
  query: z.string().max(4000).optional()
});

export type SharedExpenseInput = z.infer<typeof sharedExpenseSchema>;
export type RespondSharedExpenseInput = z.infer<typeof respondSharedExpenseSchema>;
export type UpdateSharedExpenseInput = z.infer<typeof updateSharedExpenseSchema>;
export type SharedExpensesQueryParam = z.infer<
  typeof sharedExpensesQueryParamSchema
>;
