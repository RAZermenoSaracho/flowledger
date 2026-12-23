import type { Prisma } from "@prisma/client";

/** Per-category totals for one report period, in the report's target currency. */
export type CategoryReportRow = {
  categoryId: string | null;
  categoryName: string;
  categoryType: "income" | "expense" | null;
  categoryColor: string | null;
  type: "income" | "expense";
  total: number;
  grossIncomeTotal: number;
  incomeOffsetTotal: number;
  netIncomeTotal: number;
  grossExpenseTotal: number;
  reimbursementTotal: number;
  netExpenseTotal: number;
};

/** Whether a report displays gross totals or totals net of offsets/reimbursements. */
export type ReportAmountMode = "net" | "gross";

/** Shape of a `Prisma.transaction.groupBy` row summed by execution currency, as consumed by currency-conversion aggregation. */
export type CurrencyGroupedSum = {
  _sum: { amount: import("@prisma/client").Prisma.Decimal | null };
  executionCurrency: string;
};

/** One expense considered by recurring detection: what was charged and the user's own part of it, both in `currency`. */
export type RecurringCandidate = {
  name: string;
  currency: string;
  category: string | null;
  date: Date;
  charged: Prisma.Decimal;
  own: Prisma.Decimal;
};

/** A detected monthly series: `amount` is the median own part in `currency`; `lastDate` is a local `YYYY-MM-DD`. */
export type RecurringSeries = {
  name: string;
  category: string | null;
  currency: string;
  amount: Prisma.Decimal;
  occurrences: number;
  lastDate: string;
};
