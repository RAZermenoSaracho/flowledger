import { categoryRecordsQuerySchema, financialOverviewQuerySchema, reportFiltersSchema } from "@flowledger/shared";
import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import {
  getByCategory,
  getCategoryRecordsHandler,
  getFinancialOverviewHandler,
  getMonthlyCashflow,
  getSummary
} from "./controllers/read.controller.js";

/** Express router mounted at `/reports`. */
export const reportsRouter = Router();

reportsRouter.get(
  "/summary",
  validate(reportFiltersSchema, "query"),
  asyncHandler(getSummary)
);

reportsRouter.get(
  "/by-category",
  validate(reportFiltersSchema, "query"),
  asyncHandler(getByCategory)
);

reportsRouter.get(
  "/category-records",
  validate(categoryRecordsQuerySchema, "query"),
  asyncHandler(getCategoryRecordsHandler)
);

reportsRouter.get(
  "/monthly-cashflow",
  validate(reportFiltersSchema, "query"),
  asyncHandler(getMonthlyCashflow)
);

reportsRouter.get(
  "/financial-overview",
  validate(financialOverviewQuerySchema, "query"),
  asyncHandler(getFinancialOverviewHandler)
);
