import {
  batchSettlementApprovalSchema,
  batchSettlementRequestSchema,
  approveSettlementReversalSchema,
  directSettlementSchema,
  requestSettlementReversalSchema,
  settlementApprovalPreviewQuerySchema,
  settlementApprovalSchema,
  settlementParamsSchema,
  settlementReversalParamsSchema,
  settlementReversalsQuerySchema,
  settlementRequestSchema
} from "@flowledger/shared";
import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import {
  postBatchSettlementRequests,
  postSettlementRequest,
  postSettlementReversal
} from "./controllers/create.controller.js";
import { deleteSettlementController } from "./controllers/delete.controller.js";
import { getApprovalPreview, getDebts, getSettlementReversals } from "./controllers/read.controller.js";
import {
  postApproveSettlement,
  postApproveSettlementReversal,
  postBatchApproveSettlements,
  postCancelSettlementReversal,
  postRejectSettlement,
  postRejectSettlementReversal,
  postSettle,
  postWithdrawSettlement
} from "./controllers/update.controller.js";

/** Router for `/debts` — listing debts and creating/settling settlement requests. */
export const debtsRouter = Router();
/** Router for `/settlement-reversals` — listing and deciding settlement reversal attempts. */
export const settlementReversalsRouter = Router();
/** Router for `/settlements` — approving, rejecting, withdrawing and deleting settlement requests. */
export const settlementsRouter = Router();

debtsRouter.get("/", asyncHandler(getDebts));

debtsRouter.post(
  "/settlement-requests/batch",
  validate(batchSettlementRequestSchema),
  asyncHandler(postBatchSettlementRequests)
);

debtsRouter.post(
  "/:id/settlement-request",
  validate(settlementRequestSchema),
  asyncHandler(postSettlementRequest)
);

debtsRouter.post(
  "/:id/settle",
  validate(directSettlementSchema),
  asyncHandler(postSettle)
);

settlementsRouter.get(
  "/:id/approval-preview",
  validate(settlementApprovalPreviewQuerySchema, "query"),
  asyncHandler(getApprovalPreview)
);

settlementsRouter.post(
  "/approve/batch",
  validate(batchSettlementApprovalSchema),
  asyncHandler(postBatchApproveSettlements)
);

settlementsRouter.post(
  "/:id/approve",
  validate(settlementApprovalSchema),
  asyncHandler(postApproveSettlement)
);

settlementsRouter.post(
  "/:id/reversal",
  validate(settlementParamsSchema, "params"),
  validate(requestSettlementReversalSchema),
  asyncHandler(postSettlementReversal)
);

settlementsRouter.post("/:id/reject", asyncHandler(postRejectSettlement));
settlementsRouter.post("/:id/withdraw", asyncHandler(postWithdrawSettlement));

settlementsRouter.delete(
  "/:id",
  validate(settlementParamsSchema, "params"),
  asyncHandler(deleteSettlementController)
);

settlementReversalsRouter.get("/", validate(settlementReversalsQuerySchema, "query"), asyncHandler(getSettlementReversals));
settlementReversalsRouter.post(
  "/:id/approve",
  validate(settlementReversalParamsSchema, "params"),
  validate(approveSettlementReversalSchema),
  asyncHandler(postApproveSettlementReversal)
);
settlementReversalsRouter.post("/:id/reject", validate(settlementReversalParamsSchema, "params"), asyncHandler(postRejectSettlementReversal));
settlementReversalsRouter.post("/:id/cancel", validate(settlementReversalParamsSchema, "params"), asyncHandler(postCancelSettlementReversal));
