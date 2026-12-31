/** Mirrors the Prisma `PaymentDueRule` enum. */
/** Shown wherever a member files an expense in a group category and on the group budget. */
export const GROUP_TOTALS_NOTICE =
  "Expenses filed in a group category count toward group totals that all members can see. Names, descriptions and dates of your transactions are not shown.";

export const PAYMENT_DUE_RULES = [
  "day_of_next_month",
  "days_after_closing"
] as const;
/**
 * Largest `days_after_closing` value: a due date must not fall after the next statement closing (each payment
 * window belongs to exactly one period), and the shortest cycle (February, or day 31 clamped to Feb 28) is 28 days.
 */
export const MAX_DAYS_AFTER_CLOSING = 28;
/** Mirrors the Prisma `CreditCardKind` enum. */
export const CREDIT_CARD_KINDS = [
  "payment",
  "refund",
  "cashback",
  "interest"
] as const;
/** The types a client can create and edit. */
export const WRITABLE_TRANSACTION_TYPES = ["income", "expense", "transfer"] as const;
/** Investment trades. Their `accountAmount` is the cash they move on `accountId` (fees included): in for `sell`, out for the rest. */
export const TRADE_TRANSACTION_TYPES = ["buy", "sell", "swap", "asset_transfer"] as const;
/** Every type a stored transaction can have. */
export const TRANSACTION_TYPES = [...WRITABLE_TRANSACTION_TYPES, ...TRADE_TRANSACTION_TYPES] as const;
/** Whether a stored type is an investment trade. */
export function isTradeType(type: string): type is (typeof TRADE_TRANSACTION_TYPES)[number] {
  return (TRADE_TRANSACTION_TYPES as readonly string[]).includes(type);
}
export const TRADE_READ_ONLY_MESSAGE = "Investment trades (buy, sell, swap, asset transfer) cannot be created, changed or deleted yet";
export const PROVIDER_IMPORTED_TRANSACTION_STATUSES = [
  "pending",
  "processed",
  "ignored"
] as const;
export const TRANSACTION_FILTER_TYPES = [
  "normal",
  "settlement",
  "expenseOffset"
] as const;
export const CATEGORY_TYPES = ["income", "expense"] as const;
export const SHARED_EXPENSE_STATUSES = [
  "open",
  "settled",
  "cancelled"
] as const;
export const PARTICIPANT_STATUSES = ["pending", "partial", "paid"] as const;
export const SETTLEMENT_STATUSES = ["pending", "approved", "rejected", "reversed", "withdrawn"] as const;
export const SETTLEMENT_REVERSAL_STATUSES = ["requested", "approved", "rejected", "cancelled", "voided"] as const;
export const SETTLEMENT_REVERSAL_OUTCOMES = ["removed", "kept", "already_deleted", "not_applicable"] as const;
export const SETTLEMENT_REVERSAL_KEEP_REASONS = [
  "not_consented",
  "link_mismatch",
  "corrected",
  "category_changed",
  "shared_expense_attached",
  "modified_after_consent",
  "relation_missing"
] as const;
/** Push service hostnames accepted as subscription endpoints; a `*.` prefix matches any subdomain. Keeps the server from POSTing to attacker-chosen hosts (SSRF). */
export const PUSH_ENDPOINT_HOSTS = [
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "*.push.apple.com",
  "web.push.apple.com",
  "*.notify.windows.com"
] as const;
/** Maximum push subscriptions (devices) kept per user; the oldest are dropped beyond it. */
export const MAX_PUSH_SUBSCRIPTIONS_PER_USER = 10;
export const NOTIFICATION_TYPES = [
  "group_member_added",
  "shared_expense_added",
  "debt_owes_money",
  "debt_owed_money",
  "settlement_requested",
  "settlement_approved",
  "settlement_rejected",
  "settlement_payment_registration_needed",
  "settlement_reversal_requested",
  "settlement_reversal_approved",
  "settlement_reversal_rejected",
  "settlement_reversal_cancelled",
  "provider_transactions_pending",
  "shared_expense_invited",
  "shared_expense_updated",
  "shared_expense_accepted",
  "shared_expense_rejected",
  "credit_card_period_closed",
  "credit_card_payment_due_soon",
  "credit_card_period_partially_paid",
  "credit_card_period_paid",
  "credit_card_payment_overdue",
  "notification_run_completed",
  "notification_run_failed",
  "notification_run_skipped",
  "settlement_withdrawn"
] as const;
export const IDENTITY_VISIBILITIES = [
  "username_only",
  "username_and_name"
] as const;
export const SHARE_ACCEPTANCES = ["proposed", "accepted", "rejected"] as const;
export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 30;
export const RESERVED_USERNAMES = [
  "admin",
  "support",
  "flowledger",
  "api",
  "root",
  "me",
  "settings",
  "help",
  "system",
  "null",
  "undefined"
] as const;
export const PLAN_TYPES = ["free", "flowledger_one"] as const;
export const MOBILE_SIDEBAR_SIDES = ["left", "right"] as const;

export const ACCOUNT_TYPES = [
  "cash",
  "checking",
  "savings",
  "credit_card",
  "investment",
  "crypto",
  "other"
] as const;

/**
 * Holding instrument kinds: `crypto` (a crypto asset or stablecoin code), `fiat` (uninvested cash, an ISO 4217 code),
 * `stock` and `etf` (a ticker), and `other` (a named non-exchange-traded asset with no code, such as land or a vehicle).
 */
export const HOLDING_KINDS = ["crypto", "fiat", "stock", "etf", "other"] as const;

/** Account types that hold holdings; their value is always the sum of their holdings, zero when they have none. */
export const HOLDING_ACCOUNT_TYPES = ["investment", "crypto"] as const;

/**
 * The holding kinds an account accepts, in selector order; empty for types without holdings. `investment` accounts
 * accept crypto only with `acceptsCrypto`; `crypto` accounts accept crypto and cash, whatever the flag says.
 */
export function allowedHoldingKinds(account: {
  type: string;
  acceptsCrypto?: boolean;
}): readonly (typeof HOLDING_KINDS)[number][] {
  if (account.type === "crypto") return ["crypto", "fiat"];
  if (account.type !== "investment") return [];
  return account.acceptsCrypto ? HOLDING_KINDS : HOLDING_KINDS.filter((kind) => kind !== "crypto");
}

/** Holding kinds that need a manual unit price unless provider-linked: `stock`/`etf` with an `exchange` are priced automatically. */
export const MANUALLY_PRICED_HOLDING_KINDS = ["stock", "etf", "other"] as const;

/** Security types a search result can have; the holding kind of a selected result. */
export const SECURITY_TYPES = ["stock", "etf"] as const;

/**
 * Why the latest provider attempt for a stock/ETF quote failed: credit limit hit (`rate_limited` per minute,
 * `quota_exhausted` per day), the plan does not cover the exchange, the listing is unknown, the quote data was unusable,
 * its currency differed from the listing's, or the provider was unreachable.
 */
export const SECURITY_QUOTE_FAILURE_REASONS = [
  "rate_limited",
  "quota_exhausted",
  "plan_restricted",
  "not_found",
  "invalid_quote",
  "currency_mismatch",
  "unavailable"
] as const;

/** Where a holding's valuation came from: `cash` (fiat at par), `manual` (user override), or `market` (provider quotation). */
export const HOLDING_VALUATION_SOURCES = ["cash", "manual", "market"] as const;

/** Why a holding has no value: the provider doesn't quote the code, no price data is available, or the conversion into the account currency failed. */
export const HOLDING_MISSING_REASONS = ["unsupported", "price_unavailable", "rate_unavailable"] as const;

/** 409 text for deleting a group that other users' records still reference; the web offers Archive only for this and the category variant. */
export const OTHER_USERS_GROUP_RECORDS_MESSAGE =
  "Other users have records in this group. Archive it instead.";
/** 409 text for deleting a group category that other users' records still reference. */
export const OTHER_USERS_CATEGORY_RECORDS_MESSAGE =
  "Other users have records using this category. Archive it instead.";
/** 409 text for deleting an account that transactions or holdings still reference without explicit confirmation. */
export const ACCOUNT_DELETE_CONFIRMATION_REQUIRED_MESSAGE =
  "This account has transactions or holdings. Confirm the delete explicitly, or archive it instead.";

/** 409 text for removing, demoting or leaving as the only remaining admin of a group. */
export const LAST_GROUP_ADMIN_MESSAGE =
  "A group needs at least one admin. Promote another member to admin first, or archive or delete the group instead.";

/**
 * Every field path each list accepts in `where` and `sort`; the API refuses any other path.
 * A relation path is listed only when the related record belongs to the caller.
 */
export const LIST_QUERY_FIELDS = {
  transactions: [
    "id",
    "userId",
    "name",
    "notes",
    "amount",
    "accountAmount",
    "destinationAmount",
    "feeAmount",
    "feeCurrency",
    "executionCurrency",
    "exchangeRate",
    "amountInPreferredCurrency",
    "isSettlement",
    "valueCurrency",
    "type",
    "date",
    "categoryId",
    "expenseOffsetCategoryId",
    "groupId",
    "accountId",
    "transferToAccountId",
    "creditCardKind",
    "fromDeletedCard",
    "createdAt",
    "updatedAt",
    "account.type"
  ],
  importedTransactions: [
    "id",
    "userId",
    "status",
    "provider",
    "providerUserId",
    "providerCredentialId",
    "providerAccountId",
    "providerTransactionId",
    "providerAccountRefId",
    "providerAccount.accountId",
    "connectionId",
    "transactionId",
    "categoryId",
    "description",
    "amount",
    "currency",
    "transactionDate",
    "refreshDate",
    "errorMessage",
    "createdAt",
    "updatedAt"
  ],
  accounts: [
    "id",
    "userId",
    "name",
    "identifier",
    "currency",
    "initialBalance",
    "type",
    "creditLimit",
    "statementClosingDay",
    "paymentDueRule",
    "paymentDueValue",
    "billingTimeZone",
    "annualInterestRate",
    "goalAmount",
    "goalDate",
    "isArchived",
    "archivedAt",
    "createdAt",
    "updatedAt",
    "providerAccounts"
  ],
  categories: [
    "id",
    "groupId",
    "name",
    "type",
    "color",
    "isArchived",
    "archivedAt",
    "createdAt",
    "updatedAt"
  ],
  groups: [
    "id",
    "name",
    "description",
    "ownerUserId",
    "isArchived",
    "archivedAt",
    "createdAt",
    "updatedAt"
  ],
  sharedExpenses: [
    "id",
    "title",
    "totalAmount",
    "status",
    "createdAt",
    "updatedAt"
  ],
  notificationModels: [
    "id",
    "userId",
    "name",
    "description",
    "code",
    "isActive",
    "visibility",
    "sourceVersionId",
    "notifyOnSuccess",
    "notifyOnFailure",
    "notifyOnSkip",
    "createdAt",
    "updatedAt"
  ],
  notificationRuns: [
    "id",
    "modelId",
    "userId",
    "status",
    "text",
    "reason",
    "transactionId",
    "receivedAt",
    "startedAt",
    "finishedAt"
  ]
} as const;
