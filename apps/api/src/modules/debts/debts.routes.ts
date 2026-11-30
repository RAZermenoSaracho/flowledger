import {
  batchSettlementApprovalSchema,
  batchSettlementRequestSchema,
  directSettlementSchema,
  settlementApprovalPreviewQuerySchema,
  settlementApprovalSchema,
  settlementParamsSchema,
  settlementRequestSchema
} from "@flowledger/shared";
import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import {
  postBatchSettlementRequests,
  postSettlementRequest
} from "./controllers/create.controller.js";
import { deleteSettlementController } from "./controllers/delete.controller.js";
import { getApprovalPreview, getDebts } from "./controllers/read.controller.js";
import {
  postApproveSettlement,
  postBatchApproveSettlements,
  postRejectSettlement,
  postSettle
} from "./controllers/update.controller.js";

/** Router for `/debts` — listing debts and creating/settling settlement requests. */
export const debtsRouter = Router();
/** Router for `/settlements` — approving, rejecting and deleting settlement requests. */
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

settlementsRouter.post("/:id/reject", asyncHandler(postRejectSettlement));

settlementsRouter.delete(
  "/:id",
  validate(settlementParamsSchema, "params"),
  asyncHandler(deleteSettlementController)
);
