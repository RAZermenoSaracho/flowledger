import {
  approveSettlementReversalSchema,
  batchSettlementApprovalSchema,
  batchSettlementRequestSchema,
  directSettlementSchema,
  acceptSharedExpenseSchema,
  respondSharedExpenseSchema,
  apiUserSearchQuerySchema,
  blockUserSchema,
  blockedUserParamsSchema,
  groupCategorySchema,
  groupMemberSchema,
  groupSchema,
  groupsQueryParamSchema,
  settlementApprovalPreviewQuerySchema,
  settlementApprovalSchema,
  requestSettlementReversalSchema,
  settlementParamsSchema,
  settlementReversalParamsSchema,
  settlementReversalsQuerySchema,
  settlementRequestSchema,
  sharedExpenseParamsSchema,
  sharedExpenseSchema,
  sharedExpensesQueryParamSchema,
  updateGroupMemberRoleSchema,
  updateGroupSchema,
  updateSharedExpenseSchema
} from "@flowledger/shared";
import { Router } from "express";
import { requireScope } from "../../middleware/credential.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { getApprovalPreview, getSettlementReversals } from "../debts/controllers/read.controller.js";
import { postBatchSettlementRequests, postSettlementRequest, postSettlementReversal } from "../debts/controllers/create.controller.js";
import { deleteSettlementController } from "../debts/controllers/delete.controller.js";
import {
  postApproveSettlement,
  postApproveSettlementReversal,
  postBatchApproveSettlements,
  postCancelSettlementReversal,
  postRejectSettlement,
  postWithdrawSettlement,
  postRejectSettlementReversal,
  postSettle
} from "../debts/controllers/update.controller.js";
import { postGroup, postGroupCategory, postGroupMember } from "../groups/controllers/create.controller.js";
import { deleteGroupMember } from "../groups/controllers/delete.controller.js";
import { getGroups } from "../groups/controllers/read.controller.js";
import { patchGroupMemberRole, postGroupArchive, postGroupRestore, putGroup } from "../groups/controllers/update.controller.js";
import { postBlock } from "../users/controllers/create.controller.js";
import { deleteBlock } from "../users/controllers/delete.controller.js";
import { userSearchLimiter } from "../users/utils/userRateLimits.js";
import { deleteSharedExpenseController } from "../shared-expenses/controllers/delete.controller.js";
import { postAcceptSharedExpense, postRejectSharedExpense, putSharedExpense } from "../shared-expenses/controllers/update.controller.js";
import { getBlocks, getUserSearch } from "../users/controllers/read.controller.js";
import { getSharedExpense } from "../shared-expenses/controllers/read.controller.js";
import { getV1Group, getV1SharedExpenses, postV1SharedExpense } from "./controllers/v1.groups.controller.js";
import { auditV1Write } from "./utils/v1Audit.js";

/**
 * `/v1` routes for groups, shared expenses, settlements and user search, mounted by `v1Router` after
 * `requireCredential`. Authorization (membership, group admin, debtor/creditor) is enforced by the services.
 * `DELETE /settlements/:id` hides the settlement for the caller (audited `settlement.delete`). Group delete is deliberately absent.
 */
export const v1GroupsRouter = Router();

v1GroupsRouter.get(
  "/groups",
  requireScope("read"),
  validate(groupsQueryParamSchema, "query"),
  asyncHandler(getGroups)
);
v1GroupsRouter.get("/groups/:id", requireScope("read"), asyncHandler(getV1Group));
v1GroupsRouter.get(
  "/users/search",
  requireScope("read"),
  userSearchLimiter,
  validate(apiUserSearchQuerySchema, "query"),
  asyncHandler(getUserSearch)
);
v1GroupsRouter.get(
  "/shared-expenses",
  requireScope("read"),
  validate(sharedExpensesQueryParamSchema, "query"),
  asyncHandler(getV1SharedExpenses)
);
v1GroupsRouter.get("/shared-expenses/:id", requireScope("read"), asyncHandler(getSharedExpense));

v1GroupsRouter.post(
  "/groups",
  auditV1Write("group.create"),
  requireScope("write"),
  validate(groupSchema),
  asyncHandler(postGroup)
);
v1GroupsRouter.put(
  "/groups/:id",
  auditV1Write("group.update"),
  requireScope("write"),
  validate(updateGroupSchema),
  asyncHandler(putGroup)
);
v1GroupsRouter.post(
  "/groups/:id/archive",
  auditV1Write("group.archive"),
  requireScope("write"),
  asyncHandler(postGroupArchive)
);
v1GroupsRouter.post(
  "/groups/:id/restore",
  auditV1Write("group.restore"),
  requireScope("write"),
  asyncHandler(postGroupRestore)
);
v1GroupsRouter.post(
  "/groups/:id/members",
  auditV1Write("group.add_member"),
  requireScope("write"),
  validate(groupMemberSchema),
  asyncHandler(postGroupMember)
);
v1GroupsRouter.post(
  "/groups/:id/categories",
  auditV1Write("group.create_category"),
  requireScope("write"),
  validate(groupCategorySchema),
  asyncHandler(postGroupCategory)
);
v1GroupsRouter.patch(
  "/groups/:id/members/:userId",
  auditV1Write("group.update_member_role"),
  requireScope("write"),
  validate(updateGroupMemberRoleSchema),
  asyncHandler(patchGroupMemberRole)
);
v1GroupsRouter.delete(
  "/groups/:id/members/:userId",
  auditV1Write("group.remove_member"),
  requireScope("write"),
  asyncHandler(deleteGroupMember)
);
v1GroupsRouter.post(
  "/shared-expenses",
  auditV1Write("sharedExpense.create"),
  requireScope("write"),
  validate(sharedExpenseSchema),
  asyncHandler(postV1SharedExpense)
);
v1GroupsRouter.put(
  "/shared-expenses/:id",
  auditV1Write("sharedExpense.update"),
  requireScope("write"),
  validate(updateSharedExpenseSchema),
  asyncHandler(putSharedExpense)
);
v1GroupsRouter.post(
  "/debts/:id/settlement-request",
  auditV1Write("settlement.request"),
  requireScope("write"),
  validate(settlementRequestSchema),
  asyncHandler(postSettlementRequest)
);
v1GroupsRouter.get(
  "/settlements/:id/approval-preview",
  requireScope("read"),
  validate(settlementApprovalPreviewQuerySchema, "query"),
  asyncHandler(getApprovalPreview)
);
v1GroupsRouter.post(
  "/debts/settlement-requests/batch",
  auditV1Write("settlement.requestBatch"),
  requireScope("write"),
  validate(batchSettlementRequestSchema),
  asyncHandler(postBatchSettlementRequests)
);
v1GroupsRouter.post(
  "/debts/:id/settle",
  auditV1Write("debt.settle"),
  requireScope("write"),
  validate(directSettlementSchema),
  asyncHandler(postSettle)
);
v1GroupsRouter.post(
  "/settlements/approve/batch",
  auditV1Write("settlement.approveBatch"),
  requireScope("write"),
  validate(batchSettlementApprovalSchema),
  asyncHandler(postBatchApproveSettlements)
);
v1GroupsRouter.post(
  "/settlements/:id/approve",
  auditV1Write("settlement.approve"),
  requireScope("write"),
  validate(settlementApprovalSchema),
  asyncHandler(postApproveSettlement)
);
v1GroupsRouter.post(
  "/settlements/:id/reject",
  auditV1Write("settlement.reject"),
  requireScope("write"),
  asyncHandler(postRejectSettlement)
);
v1GroupsRouter.post(
  "/settlements/:id/withdraw",
  auditV1Write("settlement.withdraw"),
  requireScope("write"),
  asyncHandler(postWithdrawSettlement)
);

v1GroupsRouter.get(
  "/settlement-reversals",
  requireScope("read"),
  validate(settlementReversalsQuerySchema, "query"),
  asyncHandler(getSettlementReversals)
);
v1GroupsRouter.post(
  "/settlements/:id/reversal",
  auditV1Write("settlementReversal.request"),
  requireScope("write"),
  validate(settlementParamsSchema, "params"),
  validate(requestSettlementReversalSchema),
  asyncHandler(postSettlementReversal)
);
v1GroupsRouter.post(
  "/settlement-reversals/:id/approve",
  auditV1Write("settlementReversal.approve"),
  requireScope("write"),
  validate(settlementReversalParamsSchema, "params"),
  validate(approveSettlementReversalSchema),
  asyncHandler(postApproveSettlementReversal)
);
v1GroupsRouter.post(
  "/settlement-reversals/:id/reject",
  auditV1Write("settlementReversal.reject"),
  requireScope("write"),
  validate(settlementReversalParamsSchema, "params"),
  asyncHandler(postRejectSettlementReversal)
);
v1GroupsRouter.post(
  "/settlement-reversals/:id/cancel",
  auditV1Write("settlementReversal.cancel"),
  requireScope("write"),
  validate(settlementReversalParamsSchema, "params"),
  asyncHandler(postCancelSettlementReversal)
);

v1GroupsRouter.delete(
  "/settlements/:id",
  auditV1Write("settlement.delete"),
  requireScope("write"),
  validate(settlementParamsSchema, "params"),
  asyncHandler(deleteSettlementController)
);
v1GroupsRouter.delete(
  "/shared-expenses/:id",
  auditV1Write("sharedExpense.delete"),
  requireScope("write"),
  validate(sharedExpenseParamsSchema, "params"),
  asyncHandler(deleteSharedExpenseController)
);

v1GroupsRouter.get("/users/blocks", requireScope("read"), asyncHandler(getBlocks));
v1GroupsRouter.post("/users/blocks", auditV1Write("user.block"), requireScope("write"), validate(blockUserSchema), asyncHandler(postBlock));
v1GroupsRouter.delete("/users/blocks/:userId", auditV1Write("user.unblock"), requireScope("write"), validate(blockedUserParamsSchema, "params"), asyncHandler(deleteBlock));
v1GroupsRouter.post("/shared-expenses/:id/accept", auditV1Write("sharedExpense.accept"), requireScope("write"), validate(acceptSharedExpenseSchema), asyncHandler(postAcceptSharedExpense));
v1GroupsRouter.post("/shared-expenses/:id/reject", auditV1Write("sharedExpense.reject"), requireScope("write"), validate(respondSharedExpenseSchema), asyncHandler(postRejectSharedExpense));
