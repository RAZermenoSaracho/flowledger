import { z } from "zod";
import { SETTLEMENT_REVERSAL_STATUSES } from "../constants/index.js";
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
  note: z.string().trim().max(500).optional().nullable(),
  /** The person owed money back keeps it: recorded with a note, nothing is returned. */
  keep: z.boolean().optional()
});

/** Maximum entries one batch settlement request or approval may carry, on every interface. */
export const BATCH_SETTLEMENT_MAX = 50;

export const settlementApprovalSchema = z.object({
  accountAmount: decimalAmountSchema.optional(),
  accountId: z.string().min(1, "Account is required"),
  categoryId: z.string().min(1, "Category is required"),
  /** Accepted and ignored: settlement records are marked and count in no total, so there is nothing to offset. */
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

/** Body of `POST /settlements/:id/reversal`: whether the requester also wants their own settlement transaction removed (explicit, no default). */
export const requestSettlementReversalSchema = z.object({ removeMyTransaction: z.boolean() }).strict();

/** Params of the `/settlement-reversals/:id/*` routes. */
export const settlementReversalParamsSchema = z.object({ id: z.string().min(1) });

const reversalsPageSchema = z.coerce.number().int().min(1).max(10_000);

/** Query of `GET /settlement-reversals`. */
export const settlementReversalsQuerySchema = z.object({
  status: z.enum(SETTLEMENT_REVERSAL_STATUSES).optional(),
  page: reversalsPageSchema.default(1)
});

/** Settlement reversals query with no defaults, for partial inputs such as the MCP list tool. */
export const settlementReversalsQueryFieldsSchema = z.object({
  status: z.enum(SETTLEMENT_REVERSAL_STATUSES).optional(),
  page: reversalsPageSchema.optional()
});

/** Body of `POST /settlement-reversals/:id/approve`: the counterparty's own consent, tied to the version of their transaction they were shown. */
export const approveSettlementReversalFieldsSchema = z
  .object({ removeMyTransaction: z.boolean(), ownTransactionUpdatedAt: z.string().datetime().optional() })
  .strict();

/** {@link approveSettlementReversalFieldsSchema} plus the rule that consent carries the shown version. */
export const approveSettlementReversalSchema = approveSettlementReversalFieldsSchema.refine((body) => !body.removeMyTransaction || Boolean(body.ownTransactionUpdatedAt), {
    path: ["ownTransactionUpdatedAt"],
    message: "ownTransactionUpdatedAt is required when removeMyTransaction is true"
  });

export type RequestSettlementReversalInput = z.infer<typeof requestSettlementReversalSchema>;
export type ApproveSettlementReversalInput = z.infer<typeof approveSettlementReversalSchema>;
export type SettlementReversalsQuery = z.infer<typeof settlementReversalsQuerySchema>;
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
