import {
  acceptSharedExpenseSchema,
  respondSharedExpenseSchema,
  sharedExpenseParamsSchema,
  sharedExpensesQueryParamSchema,
  sharedExpenseSchema,
  updateSharedExpenseSchema
} from "@flowledger/shared";
import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { postSharedExpense } from "./controllers/create.controller.js";
import { deleteSharedExpenseController } from "./controllers/delete.controller.js";
import { getSharedExpense, getSharedExpenses } from "./controllers/read.controller.js";
import {
  postAcceptSharedExpense,
  postRejectSharedExpense,
  putSharedExpense
} from "./controllers/update.controller.js";

/** Express router mounted at `/shared-expenses`. */
export const sharedExpensesRouter = Router();

sharedExpensesRouter.get(
  "/",
  validate(sharedExpensesQueryParamSchema, "query"),
  asyncHandler(getSharedExpenses)
);
sharedExpensesRouter.post(
  "/",
  validate(sharedExpenseSchema),
  asyncHandler(postSharedExpense)
);
sharedExpensesRouter.get("/:id", asyncHandler(getSharedExpense));
sharedExpensesRouter.put(
  "/:id",
  validate(updateSharedExpenseSchema),
  asyncHandler(putSharedExpense)
);
sharedExpensesRouter.delete(
  "/:id",
  validate(sharedExpenseParamsSchema, "params"),
  asyncHandler(deleteSharedExpenseController)
);
sharedExpensesRouter.post("/:id/accept", validate(acceptSharedExpenseSchema), asyncHandler(postAcceptSharedExpense));
sharedExpensesRouter.post("/:id/reject", validate(respondSharedExpenseSchema), asyncHandler(postRejectSharedExpense));
