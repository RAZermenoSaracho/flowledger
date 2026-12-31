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
  /** Set on accepted shares: others' and the user's own are each converted apart, as the category records list them. */
  line?: "others" | "own";
};

/** One expense considered by recurring detection. */
export type RecurringCandidate = {
  name: string;
  currency: string;
  category: string | null;
  date: Date;
  amount: Prisma.Decimal;
  /** The part of `amount` to report for the series, when not all of it is the user's; detection matches on `amount`. */
  net?: Prisma.Decimal;
  /** What the charge counts in the report's currency; `null` without a rate. Carried to the series unread. */
  value?: () => Promise<Prisma.Decimal | null>;
};

/** A detected monthly series: `amount` is the latest charge in `currency`; `lastDate` is a local `YYYY-MM-DD`. */
export type RecurringSeries = {
  name: string;
  category: string | null;
  currency: string;
  amount: Prisma.Decimal;
  occurrences: number;
  lastDate: string;
  value?: RecurringCandidate["value"];
};
