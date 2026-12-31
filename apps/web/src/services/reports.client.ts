import type { CategoryRecords } from "../types/reports.types";
import type { AssetAllocationReport, FinancialOverview, RateNotes, RecurringExpensesReport } from "@flowledger/shared";
import { activeTimeZone } from "../utils/dateTime";
import { apiRequest } from "./api.client";
import type {
  CashflowRow,
  CategoryChartRow,
  Summary
} from "../types/reports.types";

/** Date/group/category/currency filter params shared by all report endpoints. */
export type ReportQuery = {
  dateFrom?: string;
  dateTo?: string;
  groupIds?: string[];
  categoryIds?: string[];
  currency?: string;
  amountMode?: "net" | "gross";
  /** IANA zone in which `dateFrom`/`dateTo` are calendar days. */
  timeZone?: string;
};

/** Fetches income/expense summary totals. */
export function getSummaryReport(query: ReportQuery) {
  return apiRequest<{ summary: Summary; currency: string } & Partial<RateNotes>>(
    "/reports/summary",
    { query }
  );
}

/** Fetches per-category report rows, split into expense and income categories. */
export function getByCategoryReport(query: ReportQuery) {
  return apiRequest<{
    expenseCategories: CategoryChartRow[];
    incomeCategories: CategoryChartRow[];
    currency: string;
  } & Partial<RateNotes>>("/reports/by-category", { query });
}

/** Fetches monthly cashflow rows, bucketed by the active time zone (profile zone, else device). */
export function getMonthlyCashflowReport(query: ReportQuery) {
  return apiRequest<{ cashflow: CashflowRow[]; currency: string; partial: boolean } & Partial<RateNotes>>(
    "/reports/monthly-cashflow",
    { query: { ...query, timeZone: activeTimeZone() } }
  );
}

/** Fetches current holdings value per asset kind in `currency`. */
export function getAssetAllocationReport(currency: string) {
  return apiRequest<AssetAllocationReport>("/reports/asset-allocation", { query: { currency } });
}

/** Fetches the expenses that look monthly, with local days taken in the active time zone. */
export function getRecurringExpensesReport(currency: string) {
  return apiRequest<RecurringExpensesReport>("/reports/recurring-expenses", {
    query: { currency, timeZone: activeTimeZone() }
  });
}

/** Fetches estimated net worth and last-month savings rate, using the active time zone to pick the month. */
export function getFinancialOverview() {
  return apiRequest<FinancialOverview>("/reports/financial-overview", {
    query: { timeZone: activeTimeZone() }
  });
}

/** A category figure to explain: the report filters, the category (omitted: Uncategorized) and which figure of it. */
/** How one account's balance is reached, in the shape of a category breakdown. */
export function getAccountBreakdown(accountId: string, limit: number) {
  return apiRequest<CategoryRecords>(`/accounts/${accountId}/breakdown`, { query: { limit: String(limit) } });
}

export type CategoryRecordsRequest = ReportQuery & {
  groupId?: string;
  categoryId?: string;
  recordType?: "expense" | "income";
  scope?: "group";
  outsideBudgets?: "true";
};

/** Fetches the records behind one category figure, in the active time zone. */
export function getCategoryRecords(query: CategoryRecordsRequest & { limit?: number }) {
  return apiRequest<CategoryRecords>("/reports/category-records", { query: { ...query, limit: query.limit?.toString(), timeZone: activeTimeZone() } });
}
