import type {
  AssetAllocationQuery,
  CategoryRecordsQuery,
  FinancialOverviewQuery,
  RecurringExpensesQuery,
  ReportFilters
} from "@flowledger/shared";
import type { Request, Response } from "express";
import { serialize } from "../../../utils/serialize.js";
import { getAssetAllocationReport } from "../services/assetAllocation.service.js";
import { getCategoryRecords } from "../services/categoryRecords.service.js";
import { getFinancialOverview } from "../services/financialOverview.service.js";
import {
  getByCategoryReport,
  getMonthlyCashflowReport,
  getSummaryReport
} from "../services/read.service.js";
import { getRecurringExpensesReport } from "../services/recurringExpenses.service.js";

/** Returns income/expense/balance totals for the filtered date range and currency. */
export async function getSummary(req: Request, res: Response) {
  const filters = req.query as ReportFilters;
  const result = await getSummaryReport(req.user!.id, filters);
  res.json(result);
}

/** Returns chart-ready per-category income/expense breakdown rows for the filters. */
export async function getByCategory(req: Request, res: Response) {
  const filters = req.query as ReportFilters;
  const result = await getByCategoryReport(req.user!.id, filters);
  res.json(result);
}

/** Returns the records behind one category's net expense. */
export async function getCategoryRecordsHandler(req: Request, res: Response) {
  res.json(await getCategoryRecords(req.user!.id, req.query as CategoryRecordsQuery));
}

/** Returns month-by-month income/expense/balance rows for the filters. */
export async function getMonthlyCashflow(req: Request, res: Response) {
  const filters = req.query as ReportFilters;
  const result = await getMonthlyCashflowReport(req.user!.id, filters);
  res.json({ ...result, cashflow: serialize(result.cashflow) });
}

/** Returns the user's holdings value per asset kind. */
export async function getAssetAllocation(req: Request, res: Response) {
  res.json(await getAssetAllocationReport(req.user!.id, req.query as AssetAllocationQuery));
}

/** Returns the expenses that look monthly, with an estimated monthly total. */
export async function getRecurringExpenses(req: Request, res: Response) {
  res.json(await getRecurringExpensesReport(req.user!.id, req.query as RecurringExpensesQuery));
}

/** Returns the signed-in user's estimated net worth and last-month savings rate. */
export async function getFinancialOverviewHandler(req: Request, res: Response) {
  const { timeZone } = req.query as FinancialOverviewQuery;
  res.json(serialize(await getFinancialOverview(req.user!.id, timeZone)));
}
