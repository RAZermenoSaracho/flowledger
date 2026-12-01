import { z } from "zod";
import { decimalAmountSchema, idSchema, positiveDecimalAmountSchema } from "./common.js";

export const settlementRequestSchema = z.object({
  amount: positiveDecimalAmountSchema,
  accountAmount: decimalAmountSchema.optional(),
  accountId: z.string().min(1, "Account is required"),
  categoryId: z.string().min(1, "Category is required"),
  note: z.string().trim().max(500).optional().nullable(),
  paymentInfo: z.string().trim().max(500).optional().nullable()
});

/** Route params of `DELETE /settlements/:id`: the settlement request id. */
export const settlementParamsSchema = z.object({ id: idSchema });

export const directSettlementSchema = z.object({
  note: z.string().trim().max(500).optional().nullable()
});

/** Maximum entries one batch settlement request or approval may carry, on every interface. */
export const BATCH_SETTLEMENT_MAX = 50;

export const settlementApprovalSchema = z.object({
  accountAmount: decimalAmountSchema.optional(),
  accountId: z.string().min(1, "Account is required"),
  categoryId: z.string().min(1, "Category is required"),
  expenseOffsetCategoryId: z.string().min(1).optional().nullable()
});

/** Query of `GET /settlements/:id/approval-preview`: the creditor's prospective approval choices; every field is optional so a half-filled form still previews and reports what is missing. */
export const settlementApprovalPreviewQuerySchema = z.object({
  accountId: z.string().min(1).optional(),
  accountAmount: decimalAmountSchema.optional(),
  categoryId: z.string().min(1).optional(),
  expenseOffsetCategoryId: z.string().min(1).optional()
});

export const batchSettlementApprovalSchema = z.object({
  approvals: z
    .array(
      settlementApprovalSchema.extend({
        settlementRequestId: z.string().min(1)
      })
    )
    .min(1)
    .max(BATCH_SETTLEMENT_MAX)
});

export const batchSettlementRequestSchema = z.object({
  requests: z
    .array(settlementRequestSchema.extend({ debtId: z.string().min(1) }))
    .min(1)
    .max(BATCH_SETTLEMENT_MAX)
});

export type SettlementRequestInput = z.infer<typeof settlementRequestSchema>;
export type DirectSettlementInput = z.infer<typeof directSettlementSchema>;
export type SettlementApprovalInput = z.infer<typeof settlementApprovalSchema>;
export type BatchSettlementApprovalInput = z.infer<
  typeof batchSettlementApprovalSchema
>;
export type BatchSettlementRequestInput = z.infer<
  typeof batchSettlementRequestSchema
>;
export type SettlementApprovalPreviewQuery = z.infer<
  typeof settlementApprovalPreviewQuerySchema
>;
