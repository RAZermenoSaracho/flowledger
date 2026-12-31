import { useQuery } from "@tanstack/react-query";
import { PartialDataNotice } from "../../components/PartialDataNotice";
import { RateNotice } from "../../components/RateNotice";
import { useAuth } from "../../hooks/useAuth";
import { useHistoryState } from "../../hooks/useListView";
import { useReturnScroll } from "../../hooks/useReturnScroll";
import { listCategories } from "../../services/categories.client";
import { listGroups } from "../../services/groups.client";
import * as reportsClient from "../../services/reports.client";
import { AssetAllocationSection } from "./components/AssetAllocationSection";
import { CategoryBreakdown } from "./components/CategoryBreakdown";
import { MonthlyCashflowChart } from "./components/MonthlyCashflowChart";
import { RecurringExpensesSection } from "./components/RecurringExpensesSection";
import {
  emptyReportFilters,
  ReportFiltersCard
} from "./components/ReportFiltersCard";
import { ReportSummaryCards } from "./components/ReportSummaryCards";
import type { ReportAmountMode, ReportFilters } from "./types/reports.types";
import type { RecordsView } from "../../types/reports.types";
import { filterBoundInstant } from "../../utils/dateTime";

type ReportView = {
  amountMode: ReportAmountMode;
  filters: ReportFilters;
  currency: string | null;
  records: Record<string, RecordsView>;
};

const INITIAL_VIEW: ReportView = { amountMode: "net", filters: emptyReportFilters, currency: null, records: {} };

/** Reports page: date/group/category filters, summary cards, and cashflow/category charts. */
export function ReportsPage() {
  const auth = useAuth();
  const [view, setView, returning] = useHistoryState("report", INITIAL_VIEW);
  const { amountMode: reportAmountMode, filters, currency: pickedCurrency } = view;
  const change = (next: Partial<ReportView>) => setView((previous) => ({ ...previous, ...next }));
  const groupsQuery = useQuery({
    queryKey: ["groups"],
    queryFn: async () => (await listGroups()).groups
  });
  // The API's default, applied here because this page always names a currency.
  const groupCurrency =
    filters.groupIds.length === 1
      ? groupsQuery.data?.find((group) => group.id === filters.groupIds[0])?.currency
      : undefined;
  const currency = pickedCurrency ?? groupCurrency ?? (auth.user?.preferredCurrency || "USD");
  const reportQuery = {
    ...filters,
    dateFrom: filters.dateFrom && filterBoundInstant(filters.dateFrom, "lower"),
    dateTo: filters.dateTo && filterBoundInstant(filters.dateTo, "upper"),
    currency,
    amountMode: reportAmountMode
  };
  const allCategoriesQuery = useQuery({
    queryKey: ["categories", "all"],
    queryFn: async () => (await listCategories({ scope: "all" })).categories
  });
  const summaryQuery = useQuery({
    queryKey: ["summary", reportQuery],
    queryFn: async () => reportsClient.getSummaryReport(reportQuery)
  });
  const categoryQuery = useQuery({
    queryKey: ["category-report", reportQuery],
    queryFn: async () => reportsClient.getByCategoryReport(reportQuery)
  });
  const cashflowQuery = useQuery({
    queryKey: ["cashflow", reportQuery],
    queryFn: async () => reportsClient.getMonthlyCashflowReport(reportQuery)
  });
  const groups = groupsQuery.data ?? [];
  const allCategories = allCategoriesQuery.data ?? [];
  const selectedGroupIds = new Set(filters.groupIds);
  const categoryOptions = filters.groupIds.length
    ? groups
        .filter((group) => selectedGroupIds.has(group.id))
        .flatMap((group) => group.categories)
    : allCategories;
  const hasActiveFilters =
    Boolean(filters.dateFrom) ||
    Boolean(filters.dateTo) ||
    filters.groupIds.length > 0 ||
    filters.categoryIds.length > 0;
  const expenseCategories = categoryQuery.data?.expenseCategories ?? [];
  const incomeCategories = categoryQuery.data?.incomeCategories ?? [];
  const summary = summaryQuery.data?.summary;
  const totalIncome = summary?.reportIncome ?? 0;
  const totalExpenses = summary?.reportExpenses ?? 0;
  const reportBalance = summary?.reportBalance ?? 0;
  const cashflowRows = cashflowQuery.data?.cashflow ?? [];
  const setRecords = (categoryKey: string, records: RecordsView) =>
    setView((previous) => ({ ...previous, records: { ...previous.records, [categoryKey]: records } }));
  const reportModeLabel = reportAmountMode === "gross" ? "Gross" : "Net";
  useReturnScroll("reports", { returning, ready: Boolean(summary && categoryQuery.data && cashflowQuery.data) });

  return (
    <div className="grid gap-6">
      <ReportFiltersCard
        filters={filters}
        onFiltersChange={(next) => change({ filters: next })}
        groups={groups}
        categoryOptions={categoryOptions}
        hasActiveFilters={hasActiveFilters}
        currency={currency}
        onCurrencyChange={(next) => change({ currency: next })}
        reportAmountMode={reportAmountMode}
        onReportAmountModeChange={(next) => change({ amountMode: next })}
      />

      <RateNotice notes={[summaryQuery.data, categoryQuery.data, cashflowQuery.data]} />

      <ReportSummaryCards
        currency={currency}
        totalIncome={totalIncome}
        totalExpenses={totalExpenses}
        reportBalance={reportBalance}
        reportModeLabel={reportModeLabel}
        totalGrossIncome={summary?.totalGrossIncome ?? 0}
        totalGrossExpenses={summary?.totalGrossExpenses ?? 0}
        totalExpenseReimbursements={summary?.totalExpenseReimbursements ?? 0}
        totalIncomeOffsets={summary?.totalIncomeOffsets ?? 0}
        creditCardCredits={summary?.creditCardCredits}
      />

      <section className="grid gap-6 xl:grid-cols-2">
        <CategoryBreakdown
          title="Expenses by category"
          rows={expenseCategories}
          emptyText="No expense categories yet."
          type="expense"
          currency={currency}
          recordsQuery={reportQuery}
          records={view.records}
          onRecordsChange={setRecords}
        />
        <CategoryBreakdown
          title="Income by category"
          rows={incomeCategories}
          emptyText="No income categories yet."
          type="income"
          currency={currency}
          recordsQuery={reportQuery}
          records={view.records}
          onRecordsChange={setRecords}
        />
      </section>

      <PartialDataNotice show={cashflowQuery.data?.partial === true && !cashflowQuery.data.excluded?.length} />
      <MonthlyCashflowChart
        rows={cashflowRows}
        currency={currency}
        reportModeLabel={reportModeLabel}
      />

      <AssetAllocationSection currency={currency} />
      <RecurringExpensesSection currency={currency} />
    </div>
  );
}
