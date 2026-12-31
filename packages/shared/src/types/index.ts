import type {
  ACCOUNT_TYPES,
  HOLDING_KINDS,
  HOLDING_MISSING_REASONS,
  HOLDING_VALUATION_SOURCES,
  SECURITY_QUOTE_FAILURE_REASONS,
  SECURITY_TYPES,
  CATEGORY_TYPES,
  CREDIT_CARD_KINDS,
  PAYMENT_DUE_RULES,
  MOBILE_SIDEBAR_SIDES,
  PARTICIPANT_STATUSES,
  NOTIFICATION_TYPES,
  PLAN_TYPES,
  SETTLEMENT_REVERSAL_KEEP_REASONS,
  SETTLEMENT_REVERSAL_OUTCOMES,
  SETTLEMENT_REVERSAL_STATUSES,
  SETTLEMENT_STATUSES,
  SHARED_EXPENSE_STATUSES,
  TRADE_TRANSACTION_TYPES,
  TRANSACTION_TYPES,
  WRITABLE_TRANSACTION_TYPES
} from "../constants/index.js";

export type TransactionType = (typeof TRANSACTION_TYPES)[number];
export type WritableTransactionType = (typeof WRITABLE_TRANSACTION_TYPES)[number];
export type TradeTransactionType = (typeof TRADE_TRANSACTION_TYPES)[number];
export type PaymentDueRule = (typeof PAYMENT_DUE_RULES)[number];
export type CreditCardKind = (typeof CREDIT_CARD_KINDS)[number];
export type CategoryType = (typeof CATEGORY_TYPES)[number];
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export type HoldingKind = (typeof HOLDING_KINDS)[number];
export type HoldingValuationSource = (typeof HOLDING_VALUATION_SOURCES)[number];
export type HoldingMissingReason = (typeof HOLDING_MISSING_REASONS)[number];
export type SecurityType = (typeof SECURITY_TYPES)[number];
export type SecurityQuoteFailureReason = (typeof SECURITY_QUOTE_FAILURE_REASONS)[number];
export type SharedExpenseStatus = (typeof SHARED_EXPENSE_STATUSES)[number];
export type ParticipantStatus = (typeof PARTICIPANT_STATUSES)[number];
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];
export type SettlementReversalStatus = (typeof SETTLEMENT_REVERSAL_STATUSES)[number];
export type SettlementReversalOutcome = (typeof SETTLEMENT_REVERSAL_OUTCOMES)[number];
export type SettlementReversalKeepReason = (typeof SETTLEMENT_REVERSAL_KEEP_REASONS)[number];
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
export type PlanType = (typeof PLAN_TYPES)[number];
export type MobileSidebarSide = (typeof MOBILE_SIDEBAR_SIDES)[number];
/** A group member's role — `admin` can manage members/categories/settings, `member` cannot. */
export type GroupRole = "admin" | "member";
/** Broad classification of a provider institution/connector, used for filtering the connection picker UI. */
export type InstitutionCategory =
  | "bank"
  | "broker"
  | "exchange"
  | "wallet"
  | "government"
  | "other";

/** How any user is shown to another user: never email, phone or auth data. `displayName` is the user's name only when their visibility is `username_and_name`, else `null`. */
export type PublicUser = {
  id: string;
  username: string;
  nickname: string | null;
  displayName: string | null;
};

/** Aggregate income/expense/balance totals for a reporting period, distinguishing gross amounts from amounts net of expense reimbursements/offsets. */
export type SummaryReport = {
  totalIncome: number;
  totalGrossIncome: number;
  totalNetIncome: number;
  /** Gross income that is not net income. */
  totalIncomeOffsets: number;
  totalExpenses: number;
  totalGrossExpenses: number;
  totalExpenseReimbursements: number;
  totalNetExpenses: number;
  currentBalance: number;
};

/** One bank/institution a provider can connect to, as returned by the provider's institution catalog. */
export type ProviderInstitution = {
  provider: string;
  institutionId: string;
  name: string;
  logoUrl: string | null;
  country: string | null;
  category: InstitutionCategory;
  supportedAccountTypes: string[];
  rawData: Record<string, unknown>;
};

/** One connector option a provider offers for starting a new connection flow (may or may not map 1:1 to a `ProviderInstitution`). */
export type ProviderConnector = {
  provider: string;
  connectorId: string;
  title: string;
  description: string;
  helperText?: string;
  country: string | null;
  category: InstitutionCategory;
  coverageLabel: string;
};

/** Everything the frontend needs to render/continue a provider's connection flow — a redirect URL, an embedded widget, or both, depending on the provider. */
export type ProviderConnectionFlow = {
  provider: string;
  connectorId?: string;
  institutionId?: string;
  institutionName: string;
  flowId?: string;
  token?: string;
  url?: string;
  widget?: {
    token: string;
    config: Record<string, unknown>;
    scriptUrl?: string;
    styleUrl?: string;
  };
};

/** Lifecycle of one credit-card billing period. */
export type BillingPeriodStatus =
  | "open"
  | "pending"
  | "partially_paid"
  | "paid"
  | "paid_late"
  | "overdue";

/** Credits applied to a period, by source; decimal strings in the card currency. */
export interface CreditBreakdown {
  transfers: string;
  payments: string;
  refunds: string;
  cashback: string;
  other: string;
}

/** Live balance and limit usage of a card; decimal strings in the card currency. */
export interface CreditCardMetrics {
  currency: string;
  balance: string;
  debt: string;
  creditBalance: string;
  creditLimit: string | null;
  availableCredit: string | null;
  utilizationPercent: string | null;
  overLimit: boolean;
}

/** Interest projection for a period: `none` when nothing accrues, `unavailable` when inputs are missing. */
export interface InterestEstimate {
  status: "none" | "unavailable" | "estimated";
  amount: string | null;
  projected: boolean;
  avoidAmount: string | null;
  assumptions: string[];
}

/** One closed or open billing period. Dates are local `YYYY-MM-DD` in the card's billing time zone; `closingDebt` is null while open. */
export interface BillingPeriod {
  /** `YYYY-MM` of the period's default closing month; stable identity used to override its dates. */
  key: string;
  /** True when the closing date was manually overridden. */
  endAdjusted: boolean;
  /** True when the due date was manually overridden. */
  dueAdjusted: boolean;
  /** The closing date the card's cycle would give this period, ignoring its own override. */
  defaultEnd: string;
  /** The due date the card's cycle would give this period, ignoring its own override. */
  defaultDue: string;
  start: string;
  end: string;
  /** Period start instant (inclusive), UTC ISO, computed in the card's billing time zone. */
  startAt: string;
  /** Closing boundary instant (exclusive), UTC ISO: the start of the day after `end` in the billing time zone. */
  endAt: string;
  dueDate: string;
  status: BillingPeriodStatus;
  /** Calculated debt at closing, whether or not an amount was confirmed. */
  closingDebt: string | null;
  /** Bank-reported amount required to avoid interest, entered by the owner; replaces `closingDebt` as the obligation. Null when not confirmed. */
  statementAmount: string | null;
  /** `closingDebt - statementAmount`, signed; null when not confirmed. */
  carriedForward: string | null;
  credits: string;
  creditsBreakdown: CreditBreakdown;
  remaining: string | null;
  onTimeRemaining: string | null;
  confirmedInterest: string;
  estimate: InterestEstimate;
}

/** The stored billing configuration of a credit card, as returned by the API. */
export interface CreditCardBillingConfig {
  creditLimit: string | null;
  statementClosingDay: number;
  paymentDueRule: PaymentDueRule;
  paymentDueValue: number;
  billingTimeZone: string;
  annualInterestRate: string | null;
}

/** Response of `GET /accounts/:id/credit-card`; `periods` is one page, newest first. `config`/`openPeriod`/`current` are null when the card has no billing cycle configured. */
export interface CreditCardBilling {
  accountId: string;
  configured: boolean;
  config: CreditCardBillingConfig | null;
  metrics: CreditCardMetrics;
  openPeriod: { start: string; nextClosingDate: string; nextDueDate: string } | null;
  current: {
    closingDate: string;
    dueDate: string;
    remaining: string;
    status: BillingPeriodStatus;
    daysUntilDue: number;
    estimate: InterestEstimate;
    /** The latest closed period's calculated closing debt, confirmed amount and difference; see {@link BillingPeriod}. */
    closingDebt: string;
    statementAmount: string | null;
    carriedForward: string | null;
    /** Total balance owed minus `remaining`, signed: negative for a credit balance or when the bank asks for more than is recorded. */
    currentPeriodAmount: string;
  } | null;
  periods: BillingPeriod[];
  page: number;
  pageSize: number;
  totalPeriods: number;
}

/** Credits that reduced credit-card debt in the report range, split informationally. Decimal strings in the preferred currency. */
export interface CreditCardCredits {
  total: string;
  transfers: string;
  payments: string;
  refunds: string;
  cashback: string;
  other: string;
}

/** An existing transaction that may duplicate a pending imported row. */
export interface PossibleDuplicate {
  id: string;
  name: string;
  date: string;
  amount: string;
}

/**
 * A holding's resolved valuation. Known valuations have a decimal-string `value` in the account currency and a null
 * `missingReason`; missing ones have `value: null` and a reason, never `"0"`. `unitPrice`/`priceCurrency` keep the
 * original quotation or manual entry currency. `valuedAt` is the last successful update (null for `cash` and missing).
 * `outdatedRateAsOf` is present only when `value` was converted with a rate that is not current: when it was fetched.
 */
export interface HoldingValuation {
  source: HoldingValuationSource | null;
  unitPrice: string | null;
  priceCurrency: string | null;
  valuedAt: string | null;
  value: string | null;
  missingReason: HoldingMissingReason | null;
  outdatedRateAsOf?: string;
}

/**
 * A stored holding with its valuation. `quantity` and `manualUnitPrice` are exact decimal strings. `code` is null only for
 * `other` holdings, which are identified by `name`; `unit` is an optional descriptive unit of an `other` quantity (e.g. "m²").
 */
export interface Holding {
  id: string;
  accountId: string;
  kind: HoldingKind;
  code: string | null;
  name: string | null;
  unit: string | null;
  quantity: string;
  manualUnitPrice: string | null;
  manualPriceCurrency: string | null;
  manualPricedAt: string | null;
  /** ISO 10383 MIC of the listing; set only on provider-linked `stock`/`etf` holdings. */
  exchange: string | null;
  /** The listing's currency; set together with `exchange`. */
  quoteCurrency: string | null;
  /**
   * The market quote behind the price: the listing's shared quote for provider-linked holdings (also when a manual price
   * overrides it), the Binance price for a crypto holding valued from it; otherwise null.
   */
  marketQuote: SecurityMarketQuote | null;
  valuation: HoldingValuation;
}

/**
 * The shared, cached quote of a stock/ETF listing, or a crypto holding's Binance price (`quotedAt` and `checkedAt` are then
 * the price list's fetch time, and `stale` means that list is older than twice its refresh interval). `quotedAt` is when the price applies according to the provider ("Last
 * updated"); `checkedAt` is FlowLedger's last successful provider response ("Last checked"). `price`/`currency` are the last
 * valid quote (null before any). `stale` is true when the latest attempt failed (`failureReason` says why) or when an open
 * market returned a quote older than twice the refresh interval; a stale quote still counts in totals.
 */
export interface SecurityMarketQuote {
  provider: "twelve_data" | "binance";
  price: string | null;
  currency: string | null;
  quotedAt: string | null;
  checkedAt: string | null;
  stale: boolean;
  failureReason: SecurityQuoteFailureReason | null;
}

/** One stock/ETF listing found by `GET /currencies/securities`. A listing is identified by `symbol` + `micCode`. */
export interface SecuritySearchResult {
  symbol: string;
  name: string;
  /** Exchange display name, e.g. "NASDAQ". */
  exchange: string;
  /** ISO 10383 MIC, e.g. "XNGS". */
  micCode: string;
  country: string;
  currency: string;
  type: SecurityType;
}

/** Body of `GET /currencies/securities`: `available` is false (with no results) when search is not configured, failed, or is out of credits. */
export interface SecuritySearchResponse {
  available: boolean;
  results: SecuritySearchResult[];
}

/**
 * Progress of an account's savings goal, in the account currency (exact decimal strings). `current` is the balance, or the
 * holdings value for investment and crypto accounts; `partial` means holdings are missing a value or there are none.
 */
export interface SavingsGoalProgress {
  target: string;
  /** `YYYY-MM-DD`, or null when the goal has no date. */
  targetDate: string | null;
  current: string;
  remaining: string;
  /** Rounded down, never below 0; may exceed 100. */
  percent: number;
  requiredPerMonth: string | null;
  reached: boolean;
  overdue: boolean;
  partial: boolean;
}

/**
 * Value of an investment or crypto account, in the account currency: the sum of its holdings and the account's only value
 * (the transaction-derived balance never counts). `value` is the known subtotal (missing holdings excluded, rounded once);
 * `value` is the account's `cash` (its balance) plus its valued holdings. `status` is `partial` when any holding is
 * missing and `empty` when the account has no holdings.
 * `outdatedAsOf` is the oldest time of an outdated quote or rate behind `value`; null when all of it is current.
 */
export interface HoldingsValuation {
  currency: string;
  cash: string;
  value: string;
  status: "complete" | "partial" | "empty";
  missingCount: number;
  holdingCount: number;
  outdatedAsOf: string | null;
}

/**
 * Money transferred into and out of an investment or crypto account, in the account currency, from its transfer
 * transactions only (income, expenses and the initial balance are excluded, as are transfers from the account to itself).
 * `incoming` sums the recorded `destinationAmount` of transfers into the account and `outgoing` the recorded `accountAmount`
 * of transfers out, at the amounts stored when each transfer was made (no revaluation at current rates). `net` is
 * `incoming − outgoing`. `excludedCount` counts transfers with no recorded amount for this account, which are left out.
 * Informational only: never part of the account's value or net worth.
 */
export interface AccountContributions {
  currency: string;
  incoming: string;
  outgoing: string;
  net: string;
  transferCount: number;
  excludedCount: number;
}

/** Response of `GET`/`PATCH /accounts/:id/holdings`. */
export interface AccountHoldings {
  accountId: string;
  holdings: Holding[];
  valuation: HoldingsValuation;
}

/** Why a converted amount is not current: the price is outdated, or there is none and the amount is left out. */
export type RateStatus = "outdated" | "unavailable";

/** What a converted total is missing or relies on: `excluded` lists the currencies with no rate, which make it `partial`. */
export type RateNotes = {
  partial: boolean;
  excluded: string[];
  disclosures: ("rates_missing" | "stale_prices" | "deleted_account_currency_unknown")[];
  /** Shares of removed records with no stored date, left out of these dated figures; they make it `partial`. */
  undatedShares?: string[];
  /** When the oldest price or exchange rate behind the figures was fetched (ISO); absent when none was needed. */
  pricesAsOf?: string;
};

/** One change of an account's opening balance (the balance before all recorded transactions), as decimal strings. */
export type OpeningBalanceChange = {
  at: Date;
  reason: "bank_link" | "manual_edit" | "historical_import" | "transaction_edit" | "transaction_delete" | "cash_migration";
  before: string;
  after: string;
  /** The imported transactions behind the change; empty for `bank_link` and `manual_edit`. */
  transactionIds: string[];
};

/** What one correction does to another person, listed by a 409 `confirmation_required` response. */
export type ShareConsequence = {
  participantId: string;
  participantName: string;
  currency: string;
  from: string;
  /** `null` when an unanswered or unused share is withdrawn. */
  to: string | null;
  /** The currency of `to` when the change moves the share to another one; `currency` otherwise. */
  toCurrency?: string;
  paid: string;
  acceptance: string;
  pendingRequestIds: string[];
};

/** One entry of a share's correction history. */
export type ShareCorrection = {
  at: string;
  from: string;
  to: string;
  /** The currency of `to`, `paidTo` and `ceiling`. */
  currency: string;
  /** The currency of `from` and `paidFrom`, on the entry that moved the share to `currency`. */
  fromCurrency?: string;
  ceiling: string;
  paidFrom?: string;
  paidTo?: string;
  /** The participant kept what was owed back: nothing accepted before it counts towards `ceiling`. */
  waived?: boolean;
};
