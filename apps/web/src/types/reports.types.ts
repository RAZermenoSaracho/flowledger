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
  /** `null` for a share whose removed record never stored its date. */
  date: string | null;
  amount: string;
  currency: string;
  /** The exact signed amount the line sums, in `from`; `counted` is only its approximate conversion. */
  from: string;
  /** `null` for an account record with no applied amount: unknown, never zero. */
  summed: string | null;
  /** What else the row's amount needs said, such as an included fee. */
  note?: string | null;
  counted: string | null;
  applied: boolean;
  rate: string | null;
  rateAsOf: string | null;
  outdated: boolean;
  transactionId?: string;
  sharedExpenseId?: string;
};

/** What a "Show records" panel has open, so returning to its page reopens it. */
export type RecordsView = {
  open: boolean;
  /** Rows asked for per expanded line. */
  limits: Partial<Record<CategoryRecords["lines"][number]["key"] | "settlements", number>>;
  lines: (CategoryRecords["lines"][number]["key"] | "settlements")[];
};

/** The lines that add up to one category figure: a budget's, or a report's expense or income. */
export type CategoryRecords = RateNotes & {
  /** Whose records the figure counts: only the user's, or every group member's. */
  scope: "you" | "group" | "account";
  /** An investment or crypto account's balance before its holdings, and what its cash lines lack to add up to it. */
  cash?: string;
  cashRounding?: string;
  holdings?: {
    id: string;
    label: string;
    quantity: string;
    unitPrice: string | null;
    priceCurrency: string | null;
    pricedAt: string | null;
    rate: string | null;
    rateAsOf: string | null;
    outdated: boolean;
    value: string | null;
    missingReason: string | null;
  }[];
  /** Account records that are not in the balance for want of an applied amount. */
  uncounted?: number;
  /** What the shown subtotals lack to add up to the shown total. */
  rounding: string;
  /** The viewer's records that match but are left out as settlements. */
  settlements: {
    count: number;
    rows: { transactionId: string; name: string; date: string; amount: string; currency: string }[];
  };
  currency: string;
  /** `null` when nothing could be converted; with `partial`, only the known part. */
  total: string | null;
  lines: {
    key:
      | "expenses"
      | "income"
      | "refunds"
      | "incomeRefunds"
      | "othersShares"
      | "ownShares"
      | "otherMembers"
      | "opening"
      | "moneyIn"
      | "moneyOut"
      | "transfersIn"
      | "transfersOut"
      | "trades"
      | "settlements";
    subtotal: string | null;
    partial: boolean;
    uncounted?: number;
    /** What the shown rows lack to add up to the shown subtotal. */
    rounding: string;
    /** `null` when the records are not listed: other members'. */
    count: number | null;
    /** The exact sum per currency the records are in, each converted once; the subtotal adds these. */
    currencies: { currency: string; amount: string; converted: string | null; rate: string | null; rateAsOf: string | null; outdated: boolean }[];
    rows: CategoryRecord[];
  }[];
};
