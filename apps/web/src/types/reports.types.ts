import type { RateNotes } from "@flowledger/shared";
import type { CategoryType, CreditCardCredits, TransactionType } from "@flowledger/shared";

/** Income/expense/balance summary totals, both gross and net. */
export type Summary = {
  totalIncome: number;
  totalGrossIncome: number;
  totalNetIncome: number;
  totalIncomeOffsets: number;
  totalExpenses: number;
  totalGrossExpenses: number;
  totalExpenseReimbursements: number;
  totalNetExpenses: number;
  currentBalance: number;
  reportIncome: number;
  reportExpenses: number;
  reportBalance: number;
  /** Credit-card credits in range; separate from income in both gross and net modes. */
  creditCardCredits?: CreditCardCredits;
};

/** Per-category report row shape. */
export type CategoryReportRow = {
  categoryId: string | null;
  categoryName: string;
  categoryType: CategoryType | null;
  categoryColor?: string | null;
  type: TransactionType;
  total: number;
  grossIncomeTotal: number;
  incomeOffsetTotal: number;
  netIncomeTotal: number;
  grossExpenseTotal: number;
  reimbursementTotal: number;
  netExpenseTotal: number;
};

/** `CategoryReportRow` extended with chart display fields (label, total, fill color). */
export type CategoryChartRow = CategoryReportRow & {
  displayName: string;
  displayTotal: number;
  chartTotal: number;
  fill: string;
};

/** One month's cashflow row shape. */
export type CashflowRow = {
  month: string;
  income: number;
  expenses: number;
  grossExpenses: number;
  expenseReimbursements: number;
  netExpenses: number;
  grossIncome: number;
  incomeOffsets: number;
  netIncome: number;
  balance: number;
  reportIncome: number;
  reportExpenses: number;
};

/** One record behind a category figure; `counted` is its signed contribution, `null` when no rate exists. */
export type CategoryRecord = {
  id: string;
  name: string;
  date: string;
  amount: string;
  currency: string;
  counted: string | null;
  applied: boolean;
  rate: string | null;
  rateAsOf: string | null;
  outdated: boolean;
  transactionId?: string;
  sharedExpenseId?: string;
};

/** The four lines that add up to a category's net expense. */
/** What a "Show records" panel has open, so returning to its page reopens it. */
export type RecordsView = {
  open: boolean;
  /** Rows asked for per expanded line. */
  limits: Partial<Record<CategoryRecords["lines"][number]["key"], number>>;
  lines: CategoryRecords["lines"][number]["key"][];
};

export type CategoryRecords = RateNotes & {
  currency: string;
  /** `null` when nothing could be converted; with `partial`, only the known part. */
  total: string | null;
  lines: {
    key: "expenses" | "refunds" | "othersShares" | "ownShares";
    subtotal: string | null;
    partial: boolean;
    count: number;
    rows: CategoryRecord[];
  }[];
};
