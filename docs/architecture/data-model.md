# Data Model

Source of truth: `database/prisma/schema.prisma`

---

## Enums

| Enum | Values |
|---|---|
| `NotificationModelVisibility` | `private`, `public` |
| `NotificationRunStatus` | `queued`, `processing`, `completed`, `skipped`, `failed` |
| `CategoryType` | `income`, `expense` |
| `TransactionType` | `income`, `expense`, `transfer`, `buy`, `sell`, `swap`, `asset_transfer` |
| `AccountType` | `cash`, `checking`, `savings`, `credit_card`, `investment`, `crypto`, `other` |
| `HoldingKind` | `crypto`, `fiat`, `stock`, `etf`, `other` |
| `SharedExpenseStatus` | `open`, `settled`, `cancelled` |
| `ParticipantStatus` | `pending`, `partial`, `paid` |
| `SettlementStatus` | `pending`, `approved`, `rejected`, `reversed`, `withdrawn` |
| `SettlementReversalStatus` | `requested`, `approved`, `rejected`, `cancelled`, `voided` |
| `SettlementReversalOutcome` | `removed`, `kept`, `already_deleted`, `not_applicable` |
| `SettlementReversalKeepReason` | `not_consented`, `link_mismatch`, `corrected`, `category_changed`, `shared_expense_attached`, `modified_after_consent`, `relation_missing` |
| `GroupRole` | `admin`, `member` |
| `NotificationType` | `group_member_added`, `shared_expense_added`, `debt_owes_money`, `debt_owed_money`, `settlement_requested`, `settlement_approved`, `settlement_rejected`, `settlement_payment_registration_needed`, `settlement_reversal_requested`, `settlement_reversal_approved`, `settlement_reversal_rejected`, `settlement_reversal_cancelled`, `provider_transactions_pending`, `credit_card_period_closed`, `credit_card_payment_due_soon`, `credit_card_period_partially_paid`, `credit_card_period_paid`, `credit_card_payment_overdue`, `notification_run_completed`, `notification_run_failed`, `notification_run_skipped`, `settlement_withdrawn` |
| `PaymentDueRule` | `day_of_next_month`, `days_after_closing` |
| `CreditCardKind` | `payment`, `refund`, `cashback`, `interest` |

---

## Models

### User

Core user record. All user-owned data cascades on delete.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `name` | String | Display name |
| `nickname` | String? | Optional public, non-unique, searchable nickname (1–40 trimmed characters); null when cleared; no controls or leading @ |
| `email` | String | Unique, used for login. Stored trimmed and lowercase (shared `emailSchema`); case-insensitive uniqueness is enforced by the raw-SQL unique index `User_email_lower_key` on `lower(email)`, which Prisma does not model |
| `passwordHash` | String? | Null for OAuth-only users |
| `avatarUrl` | String? | URL to avatar image. A local `/uploads/avatars/<userId>-<ts>.<ext>` file is deleted when the user uploads a replacement; external URLs are never touched |
| `planType` | String | Default `"free"` |
| `preferredCurrency` | String? | ISO 4217 code (e.g. `"MXN"`); null means no preference |
| `timeZone` | String? | IANA zone that interprets bare local dates when a request names none; null until set (the web initializes it from the browser once). Precedence: request `timeZone`, then this, then UTC |
| `mobileSidebarSide` | String | Default `"left"`; which side the mobile nav sidebar opens from |
| `createdAt` / `updatedAt` | DateTime | Auto-managed |

Relations: `authAccounts`, `accounts`, `categoryMemberships`, `transactions`, `providerConnections`, `providerAccounts`, `providerImportedTransactions`, `providerWebhookEvents`, `ownedSharedExpenses`, `sharedExpenseParticipations`, `settlementRequestsMade`, `settlementRequestsReceived`, `groupMemberships`, `ownedGroups`, `notifications`, `notificationModels`, `refreshTokens`, `apiKeys`

---

### RefreshToken

An opaque, rotating refresh token backing a user's session (see [Authentication and sessions](../domains/identity/authentication.md)).

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `userId` | String | FK → User |
| `tokenHash` | String (unique) | SHA-256 hash of the opaque token value; the plaintext is never stored |
| `expiresAt` | DateTime | |
| `revokedAt` | DateTime? | Set when the successor token is first used, on logout, or on password change |
| `persistent` | Boolean (default `true`) | `false` for a browser session: no cookie `Max-Age`, 24-hour server lifetime |
| `previousTokenId` | String? | The token this one replaced at rotation; no foreign key |

---

### ApiKey

A personal API key owned by a user. The plaintext key is never stored.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `userId` | String | FK → User; cascades on user delete |
| `name` | String | User-provided label |
| `hint` | String | First 8 characters of the key |
| `secretHash` | String (unique) | SHA-256 hex digest of the key |
| `scopes` | String[] | `['read']` or `['read', 'write']` |
| `expiresAt` | DateTime? | Optional expiry |
| `revokedAt` | DateTime? | Set when revoked |
| `lastUsedAt` | DateTime? | Most recent recorded use |
| `createdAt` | DateTime | Defaults to creation time |

Index: `userId`

---

### OAuthGrant

One row per approved MCP OAuth connection: the client, scopes, lifetime, the single-use authorization code and the current token pair. Only SHA-256 hashes of codes and tokens are stored. Rows are kept after revocation (`revokedAt`) so replays stay detectable. A row whose code was never exchanged (`codeUsedAt` null) is an unfinished grant and is not listed to the user.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK; also the credential id of its tokens |
| `userId` | String | FK → User; cascades on user delete |
| `clientId` / `clientName` | String | CIMD URL and the name snapshotted at consent |
| `redirectUri` | String | The exact URI the code was delivered to |
| `scopes` | String[] | `['read']` or `['read', 'write']` |
| `codeChallenge` | String | PKCE S256 challenge |
| `codeHash` / `codeExpiresAt` / `codeUsedAt` | String (unique) / DateTime / DateTime? | 60 s single-use code |
| `accessTokenHash` / `accessExpiresAt` | String? (unique) / DateTime? | `flo_` token, at most 1 h and never past `expiresAt` |
| `refreshTokenHash` | String? (unique) | Current `flr_` token |
| `prevRefreshTokenHash` / `rotatedAt` | String? / DateTime? | Previous refresh token and when it rotated (30 s retry grace) |
| `expiresAt` | DateTime? | Grant expiry chosen at consent; `null` = Never; never extended |
| `revokedAt` / `lastUsedAt` / `createdAt` | DateTime? / DateTime? / DateTime | |

Indexes: `userId`, `prevRefreshTokenHash`

---

### UserAuthAccount

OAuth and provider user mappings. Also used to store the Syncfy `idUser → FlowLedger user` mapping.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `userId` | String | FK → User |
| `provider` | String | `"google"`, `"syncfy"`, etc. |
| `providerAccountId` | String | Provider's user/account ID |
| `email` | String | Email on the provider account |

Unique: `(provider, providerAccountId)`

---

### Account

A financial account owned by a user. Can be manual (user-created) or linked to a provider account.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `userId` | String | FK → User |
| `name` | String | Display name |
| `type` | AccountType | Enum |
| `identifier` | String? | Last 4 digits, IBAN tail, etc. |
| `currency` | String | ISO 4217 code, default `"USD"`; the account's native currency |
| `initialBalance` | Decimal(30,18) | Starting balance; locked currency once any transaction references the account |
| `isArchived` | Boolean | Soft delete |
| `archivedAt` | DateTime? | When archived |
| `acceptsCrypto` | Boolean | Default `false`; whether an `investment` account may hold crypto, always `false` for other types |
| `creditLimit` | Decimal(38,18)? | Credit cards only; card limit in the account currency |
| `statementClosingDay` | Int? | Credit cards only; day of month (1-31) the statement closes, clamped to short months |
| `paymentDueRule` | PaymentDueRule? | Credit cards only; how the due date derives from the closing date |
| `paymentDueValue` | Int? | Credit cards only; day of next month (`day_of_next_month`, 1..closing day) or days after closing (`days_after_closing`, 1..28) |
| `billingTimeZone` | String? | Credit cards only; IANA zone in which closing and due dates are evaluated |
| `annualInterestRate` | Decimal(38,18)? | Credit cards only; annual rate in percent (0-1000) used for interest estimates |
| `goalAmount` | Decimal(38,18)? | Savings goal target in the account currency; never on a credit card |
| `goalDate` | Date? | Optional target date of the goal |

The cycle fields (`statementClosingDay`, `paymentDueRule`, `paymentDueValue`, `billingTimeZone`) are set all together or not at all.

Relations: `transactions` (from account), `transferDestinationTransactions` (to account in transfers), `providerAccounts`, `holdings`

Only `investment` and `crypto` accounts may have holdings. Their value is the account balance (their cash) plus the sum of known holding values (see [Holdings](../domains/accounts/holdings.md)). Crypto accounts accept crypto and cash holdings; investment accounts accept every kind, crypto only with `acceptsCrypto`.

---

### CreditCardPeriodOverride

Optional per-period manual closing date, due date and/or bank-reported amount required to avoid interest (`statementAmount`, `Decimal(38,18)`) of a credit card. Billing periods themselves are never stored; a period is identified by `monthIndex` (`year * 12 + month - 1` of its default closing month, shown to clients as the `YYYY-MM` `key`). Unique `(accountId, monthIndex)`; `userId` indexed; cascades from User and Account. `closingDate` and `dueDate` are `Date` columns, null meaning "use the card's default"; a null `statementAmount` means "use the calculated closing debt"; a row exists only while at least one of the three is set. Overrides are pure billing inputs: no ledger row or balance depends on them.

### Holding

One position in an `investment` or `crypto` account. Quantities are manual; valuations come from a manual override or a market quotation at read time and are never stored, apart from the manual override itself.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `userId` | String | FK → User (cascade); every query scopes by it |
| `accountId` | String | FK → Account (cascade) |
| `kind` | HoldingKind | `fiat` = uninvested cash (ISO 4217 `code`), `crypto` = crypto asset; `stock`, `etf`, `other` = manually priced assets |
| `code` | String? | Upper-case instrument code; null for `other`; `(accountId, kind, code, exchange)` is unique, and the partial unique index `Holding_accountId_kind_code_unlinked_key` (`WHERE exchange IS NULL`, raw SQL in migration `20261118120000_holding_unlinked_uniqueness`, not expressible in `schema.prisma`) makes each unlinked `(kind, code)` unique too, since Postgres treats NULLs as distinct. `other` rows (null code) never conflict |
| `name` | VarChar(80)? | Required for `other`, optional otherwise (a linked stock/ETF stores the instrument name) |
| `unit` | VarChar(20)? | Optional quantity unit for `other` only |
| `quantity` | Decimal(38,18) | Exact positive quantity; fiat limited to the currency's minor units |
| `exchange` | VarChar(10)? | ISO 10383 MIC of a provider-linked stock/ETF listing (for example `XNGS`); null otherwise. Create-only, immutable |
| `quoteCurrency` | VarChar(10)? | Currency of the linked listing, set with `exchange`. Create-only, immutable |
| `manualUnitPrice` | Decimal(38,18)? | Optional override for crypto and provider-linked stock/ETF; required for unlinked stock/ETF and other; never used for fiat |
| `manualPriceCurrency` | String? | Currency of the manual price, stored as entered |
| `manualPricedAt` | DateTime? | When the manual valuation was set (or the date the user entered); unchanged by quantity-only edits |
| `createdAt` / `updatedAt` | DateTime | |

### ManualPricePoint

History of a holding's manual prices, written in the same transaction as the holding. Nothing reads it yet. It has no `userId`: any future read goes through the owned holding.

| Field | Type | Notes |
|---|---|---|
| `id` | String | PK |
| `holdingId` | String | FK → Holding (cascade), indexed |
| `price` | Decimal(38,18) | Manual unit price |
| `currency` | String | Currency of the price |
| `pricedAt` | DateTime | Valuation date of the price |
| `createdAt` | DateTime | |

### SecurityQuote

Shared cache of the last market quote of a stock/ETF listing, for every user holding it. It is public market data with no `userId`, is only exposed through an owned holding, and is filled only for listings someone holds. Not a securities catalog: it stores no names or types. Deleting rows loses only cached prices.

| Field | Type | Notes |
|---|---|---|
| `symbol`, `exchange` | VarChar(15), VarChar(10) | Composite PK: the ticker and its MIC |
| `currency` | VarChar(10)? | Quote currency reported by the provider |
| `price` | Decimal(38,18)? | Last valid price, parsed from the provider's decimal string |
| `quotedAt` | DateTime? | When the price applies (provider `last_quote_at`, else `timestamp`); the holding's "Last updated" |
| `checkedAt` | DateTime? | Last successful provider response ("Last checked") |
| `marketOpen` | Boolean? | `is_market_open` at `checkedAt` |
| `failedAt`, `failureReason`, `failureCount` | DateTime?, VarChar(40)?, Int | Latest failed attempt and the consecutive count; cleared by a success. A failure never changes `price`, `currency`, `quotedAt` or `checkedAt` |
| `nextAttemptAt` | DateTime | Earliest next provider call; doubles as the 2-minute claim lease that deduplicates concurrent refreshes |

### ProviderCreditWindow

Shared provider credit ledger so restarts and several processes draw on one budget. Composite PK `(provider, kind, windowStart)` with `kind` `minute` or `day` (UTC) and `used` credits. Rows older than two days are deleted when the first window of a UTC day is created.

---

### Category

A transaction category. Can be personal (no group) or group-scoped.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `groupId` | String? | FK → Group (null = personal category) |
| `name` | String | Display name |
| `type` | CategoryType | `income` or `expense` |
| `color` | String? | Hex color for UI |
| `isArchived` | Boolean | Soft delete |
| `archivedAt` | DateTime? | When archived |

Relations: `users` (CategoryUser), `transactions`, `expenseOffsetTransactions`, `providerImportedTransactions`

---

### CategoryUser

Many-to-many join between Category and User. A user must be linked to a category to use it. Holds that user's `monthlyBudget` and `monthlyBudgetCurrency` (both null when unset).

| Field | Notes |
|---|---|
| `categoryId` + `userId` | Unique composite |

---

### GroupCategoryBudget

The shared monthly limit of a group category, apart from `Category` so no category include carries it. Deleted with the category.

| Field | Notes |
|---|---|
| `categoryId` | PK, FK → Category |
| `amount` | Decimal(38, 18) |
| `currency` | The group currency when it was saved |

---

### Transaction

A financial transaction. The core financial record.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `userId` | String | FK → User (owner) |
| `name` | String | Description / merchant |
| `amount` | Decimal(30,18) | Always positive; type indicates direction. Denominated in `executionCurrency` |
| `accountAmount` | Decimal(30,18)? | Applied to `accountId` in that account's currency; equals `amount` when currencies match; null without an account |
| `destinationAmount` | Decimal(30,18)? | Credited to `transferToAccountId` in its currency; transfers only |
| `feeAmount` / `feeCurrency` | Decimal(30,18)? / String? | Optional explicit fee, set together; currency is the source amount's or the destination account's. Detail only |
| `executionCurrency` | String | ISO 4217 code, default `"USD"`; the currency the transaction was recorded in |
| `exchangeRate` | Decimal(20,8) | Default `1`; rate from `executionCurrency` to the owner's `preferredCurrency` at creation/edit time |
| `amountInPreferredCurrency` | Decimal(38,18) | `amount * exchangeRate`, snapshotted at creation/edit time — not re-converted if the user's `preferredCurrency` changes later |
| `valueCurrency` | String? | Currency of `amountInPreferredCurrency`; null with a value means unknown |
| `type` | TransactionType | `income`, `expense`, `transfer`, or an [investment trade](../domains/transactions/README.md#investment-trades) |
| `date` | DateTime | Transaction date |
| `categoryId` | String? | FK → Category |
| `expenseOffsetCategoryId` | String? | For income that offsets an expense category |
| `groupId` | String? | FK → Group (group transaction) |
| `accountId` | String? | FK → Account (source account) |
| `transferToAccountId` | String? | FK → Account (destination, transfers only) |
| `notes` | String? | User notes |
| `creditCardKind` | CreditCardKind? | `payment`, `refund`, `cashback`, or `interest`; set on credit-card transactions and validated server-side. Income keeps it after its card is deleted |
| `fromDeletedCard` | Boolean | Default `false`; card income, or a transfer into a card, whose card was deleted: a card credit, not earned income. Set by account deletion only |
| `deletedAccountCurrency` | String? | Currency of a deleted account: of `accountAmount` on income and expense, of `destinationAmount` on a transfer into a card. Set by account deletion only; `null` for accounts deleted earlier |

Key constraints:
- Transfer transactions: `accountId` and `transferToAccountId` required, no category or group.
- `expenseOffsetCategoryId` only allowed on income transactions. Used for settlement payments received that offset an expense.
- `sharedExpense` (one-to-one optional): transaction can have an attached shared expense.

Relations: `relations` / `relatedBy` (TransactionRelation, not exposed by the read API; see [Corrections and relations](../domains/transactions/corrections-and-relations.md)), `sharedExpense`, `debtorSettlementRequest`, `creditorSettlementRequest`, `providerImportedTransaction`

---

### TransactionIdempotencyKey

The retry key of a transaction create ([rules](../api/rest-v1.md#create-a-transaction)). Lives as long as its transaction; never returned by the API.

| Field | Type | Notes |
|---|---|---|
| `userId` | String | FK → User, `onDelete: Cascade`; primary key with `key` |
| `key` | String | Client-supplied, 1 to 128 characters |
| `requestHash` | String | SHA-256 of the validated request body |
| `transactionId` | String | FK → Transaction, `onDelete: Cascade` |
| `createdAt` | DateTime | When the create happened |

---

### TransactionRelation

Directed relationship between two transactions.

| Field | Type | Notes |
|---|---|---|
| `transactionId` | String | FK → Transaction |
| `relatedTransactionId` | String | FK → Transaction |
| `relationType` | String | Currently `"settlement_payment"` |

When a settlement is approved, two reciprocal relations are created (one for the debtor transaction, one for the creditor transaction).

---

### Group

A shared group (replaces old "Household" concept). Groups own categories and contain transactions.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `name` | String | Group name |
| `description` | String? | Optional description |
| `ownerUserId` | String | FK → User (creator / admin) |
| `currency` | String? | Currency of group budgets and group figures; null until an admin sets it |
| `isArchived` | Boolean | Soft delete |
| `archivedAt` | DateTime? | When archived |

Relations: `members` (GroupMember), `categories`, `transactions`

---

### GroupMember

Membership record linking a User to a Group.

| Field | Type | Notes |
|---|---|---|
| `groupId` | String | FK → Group |
| `userId` | String | FK → User |
| `role` | GroupRole | `admin` or `member` |

Unique: `(groupId, userId)`

---

### SharedExpense

An expense split across multiple participants. Attached 1:1 to a Transaction until the owner deletes that transaction; it then survives detached.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `transactionId` | String? (unique) | FK → Transaction, `onDelete: SetNull`; `null` means the original transaction was deleted |
| `originType` / `originCurrency` | TransactionType? / String? | Snapshot written when the original transaction is deleted; `null` while attached |
| `originGroupId` / `originCategoryId` | String? | Snapshot of the original's Group and category (no FK); hidden from viewers outside the Group |
| `originTransactionDeletedAt` | DateTime? | When the original transaction was deleted, set with the detach; `null` for expenses detached before it existed (UI shows no date) |
| `ownerUserId` | String | FK → User (who paid) |
| `title` | String | Display title |
| `totalAmount` | Decimal(38,18) | Total expense amount |
| `status` | SharedExpenseStatus | `open`, `settled`, `cancelled` |

Relations: `participants` (SharedExpenseParticipant)

---

### SharedExpenseParticipant

One participant's share of a shared expense. Can be a registered user or a named non-user.

| Field | Type | Notes |
|---|---|---|
| `sharedExpenseId` | String | FK → SharedExpense |
| `userId` | String? | FK → User (null for non-registered participants) |
| `participantName` | String | Display name |
| `currency` | String | ISO 4217 code, default `"USD"`; inherited from the underlying transaction's `executionCurrency` |
| `shareAmount` | Decimal(38,18) | What they owe |
| `paidAmount` | Decimal(38,18) | What they've paid so far |
| `status` | ParticipantStatus | `pending`, `partial`, `paid` |

Relations: `settlementRequests` (SettlementRequest)

---

### SettlementRequest

A formal request from a debtor to a creditor to settle a shared expense debt. Triggers transaction creation on approval.

| Field | Type | Notes |
|---|---|---|
| `sharedExpenseParticipantId` | String | FK → SharedExpenseParticipant |
| `debtorUserId` | String | FK → User |
| `creditorUserId` | String | FK → User |
| `amount` | Decimal(38,18) | Settlement amount, in the debt currency |
| `debtorAccountAmount` | Decimal(30,18)? | Amount applied to the debtor account, stated when its currency differs from the debt's |
| `status` | SettlementStatus | `pending`, `approved`, `rejected`, `reversed`, `withdrawn` |
| `note` / `paymentInfo` | String? | Optional notes |
| `debtorAccountId` | String? | Debtor's payment account |
| `debtorCategoryId` | String? | Debtor's expense category |
| `creditorAccountId` | String? | Creditor's income account |
| `creditorCategoryId` | String? | Creditor's income category |
| `debtorTransactionId` | String? (unique) | Created on approval |
| `creditorTransactionId` | String? (unique) | Created on approval |
| `approvedAt` | DateTime? | When approved |
| `linkedTransactionDeletedAt` | DateTime? | Set once when either settlement transaction is deleted; the status and the share stay unchanged |
| `hiddenByDebtorAt` / `hiddenByCreditorAt` | DateTime? | Per-party history hiding; a view filter only, never exposed by the API |

**Row semantics.** An approved row is *applied* (`isAppliedSettlement` in `debts/utils/settlementApplied.ts`) when `creditorAccountId` is set (approval sets it together with the `paidAmount` change, even if its transactions were later deleted) or when both account ids are null (a direct settle row: approved, outstanding amount, null accounts, categories and transaction ids). An approved row with a `debtorAccountId` and no `creditorAccountId` is a legacy artifact of the old direct-settle pending-flip: it never changed `paidAmount`, stays as history and cannot be deleted. Only applied rows can be reversed; any non-pending row can be hidden by either party. There is no `source` column.

---

### SettlementReversal

One reversal attempt of an applied settlement (see [Settlement hiding and reversal](../domains/sharing/settlement-hiding-and-reversal.md)). Rows are never reused and outlive the settlement.

| Field | Type | Notes |
|---|---|---|
| `settlementRequestId` | String? | FK → SettlementRequest, `SetNull`: the evidence survives deletion of the shared expense |
| `openSlot` | String? (unique) | Equals `settlementRequestId` while `status = requested`, else null: one open attempt per settlement without raw SQL |
| `status` | SettlementReversalStatus | `requested`, `approved`, `rejected`, `cancelled`, `voided` (system: the expense was deleted while open) |
| `requestedByUserId` / `counterpartyUserId` | String | FK → User, cascade delete |
| `requesterIsDebtor` | Boolean | Which side the requester is |
| `debtorRemovesTransaction` / `creditorRemovesTransaction` | Boolean | Per-side consent to remove the party's own settlement transaction |
| `debtorConsentTxUpdatedAt` / `creditorConsentTxUpdatedAt` | DateTime? | `Transaction.updatedAt` when that owner consented; any later edit keeps the transaction |
| `debtorOutcome` / `creditorOutcome` | SettlementReversalOutcome? | Null until resolved |
| `debtorKeepReason` / `creditorKeepReason` | SettlementReversalKeepReason? | Why a transaction was kept |
| `removedDebtorTransactionId` / `removedCreditorTransactionId` | String? | Plain values (no FK), joinable to `TransactionCorrection` |
| `amount`, `currency`, `sharedExpenseId`, `sharedExpenseTitle` | Decimal / String | Plain-value snapshots |
| `createdAt`, `resolvedAt`, `resolvedByUserId` | DateTime / String? | Request and resolution times; no resolver for `voided` |

Deleting a user deletes the reversal rows they are a party of (cascade on both user FKs, consistent with the pre-production data policy).

---

### TransactionCorrection

Append-only history of financial edits and deletions. Changes of an account's `initialBalance` are stored here too, with the account id as `transactionId`, `previous` `{initialBalance}` and `corrected` `{initialBalance, reason, transactionIds}` (`bank_link`, `manual_edit`, `historical_import`, `transaction_edit`, `transaction_delete`, `cash_migration`). Forward-only: nothing is backfilled and creation writes no row.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `transactionId` | String | No FK, so rows outlive the transaction |
| `userId` | String | FK → User (owner and actor), cascade delete |
| `action` | TransactionCorrectionAction | `update`, `delete` |
| `previous` | Json | `type`, `amount`, `executionCurrency`, `accountId`, `transferToAccountId`, `accountAmount`, `destinationAmount`, `feeAmount`, `feeCurrency`, `date`; decimals as strings |
| `corrected` | Json? | Same shape; null on delete |
| `createdAt` | DateTime | |

Index: `(userId, transactionId, createdAt)`.

---

### Notification

In-app notification for a user.

| Field | Type | Notes |
|---|---|---|
| `userId` | String | FK → User |
| `type` | NotificationType | Enum |
| `title` | String | Short title |
| `message` | String | Full message |
| `readAt` | DateTime? | Null = unread |
| `metadata` | Json? | Typed JSON with context (IDs, counts) |
| `dedupeKey` | String? | Idempotency key for generated notifications; unique per user via `(userId, dedupeKey)` (nulls are not deduplicated) |
| `pushedAt` | DateTime? | Set when browser push delivery was claimed; unread rows created in the last 10 minutes with `pushedAt = null` are pending |

---

### PushSubscription

One browser/device Web Push subscription (see `openspec/specs/browser-push-notifications`). Deleted with its user.

| Field | Type | Notes |
|---|---|---|
| `userId` | String | FK → User (cascade) |
| `endpoint` | String | Unique; re-bound to the latest subscribing user |
| `p256dh` / `auth` | String | Encryption keys from the browser subscription |
| `userAgent` | String? | Informational device label |
| `lastSuccessAt` | DateTime? | Last accepted push |

---

### ProviderConnection

Represents a bank connection credential established through a provider.

| Field | Type | Notes |
|---|---|---|
| `userId` | String | FK → User |
| `provider` | String | `"syncfy"` |
| `providerUserId` | String? | Provider's internal user ID |
| `providerCredentialId` | String | Provider's credential ID (Syncfy `id_credential`) |
| `institutionId` | String? | Bank/institution identifier |
| `institutionName` | String? | Display name |
| `institutionMetadata` | Json? | Raw institution data |
| `status` | String | `active`, `sync_failed`, `reconnect_required` |
| `failureReason` | String? | Error message if failed |
| `requiresManualReconnect` | Boolean | True when user must re-auth via widget |
| `lastSyncAt` / `lastSyncSuccessAt` / `lastSyncFailureAt` | DateTime? | Sync timestamps |
| `rawData` | Json? | Stores sanitized `syncfyRefreshMetadata` (endpoint paths, no secrets) |

Unique: `(provider, providerCredentialId)`

---

### ProviderAccount

A bank account imported from a provider. Links to a user's FlowLedger Account once confirmed.

| Field | Type | Notes |
|---|---|---|
| `userId` | String | FK → User |
| `connectionId` | String? | FK → ProviderConnection |
| `accountId` | String? | FK → Account (null until confirmed) |
| `provider` | String | `"syncfy"` |
| `providerUserId` | String? | Provider's internal user ID |
| `providerCredentialId` | String | Provider credential |
| `providerAccountId` | String | Provider's account ID |
| `institutionMetadata` | Json? | Raw institution data |
| `accountMetadata` | Json? | `{name, type, currency, balance}` |
| `balanceAsOf` | DateTime? | When we fetched the bank balance behind the linked account; set on confirming a link, `null` when unknown ([Accounts](../domains/accounts/README.md#bank-balance-snapshot)) |
| `status` | String | `active`, `sync_failed`, `reconnect_required` |
| `failureReason` | String? | Error message if failed |
| `requiresManualReconnect` | Boolean | True when connection requires re-auth |
| `lastSyncAt` / `lastSyncSuccessAt` / `lastSyncFailureAt` | DateTime? | Sync timestamps — tracked per-account in addition to per-connection, since `accountSyncSummary.ts` falls back to the parent `ProviderConnection`'s values when an account's own are unset |
| `rawData` | Json? | Raw provider response |

Unique: `(provider, providerCredentialId, providerAccountId)`

---

### ProviderImportedTransaction

A transaction fetched from a provider and staged for user review. Becomes a Transaction on import.

| Field | Type | Notes |
|---|---|---|
| `userId` | String? | FK → User |
| `connectionId` | String? | FK → ProviderConnection |
| `providerAccountRefId` | String? | FK → ProviderAccount |
| `transactionId` | String? (unique) | FK → Transaction (set on import) |
| `categoryId` | String? | Pre-selected category |
| `provider` | String | `"syncfy"` |
| `providerUserId` | String? | Provider's internal user ID |
| `providerTransactionId` | String | Provider's transaction ID |
| `providerCredentialId` | String | Provider credential |
| `providerAccountId` | String | Provider account |
| `description` | String | Raw transaction description |
| `amount` | Decimal(38,18) | Negative = expense, positive = income |
| `currency` | String | ISO currency code |
| `transactionDate` | DateTime | Transaction date |
| `refreshDate` | DateTime? | When provider refreshed it |
| `status` | String | `pending`, `processed`, `ignored`, `imported` |
| `errorMessage` | String? | Error detail if import/processing failed |
| `rawData` | Json | Raw provider response |

Unique: `(provider, providerTransactionId)`

Status lifecycle: `pending` → `processed` (imported by user) or `ignored` (user dismissed). `imported` is a legacy status that resolves to `pending` (no transaction linked) or `processed` (transaction linked).

---

### ProviderWebhookEvent

Audit log of all incoming webhook events from providers.

| Field | Type | Notes |
|---|---|---|
| `userId` | String? | Resolved FlowLedger user |
| `provider` | String | `"syncfy"` |
| `providerUserId` | String? | Provider's internal user ID (`id_user`), from the event header |
| `providerExternalId` | String? | The FlowLedger user ID as Syncfy echoes it back (`id_external`) |
| `providerCredentialId` | String? | Provider credential (`id_credential`), from the event payload |
| `providerEventId` | String | Provider's event ID (or generated) |
| `rid` | String? | Syncfy's batch/request ID for the webhook delivery that carried this event |
| `eventName` | String | Event type (e.g., `credentials.refreshed`) |
| `rawPayload` | Json | Parsed event payload |
| `rawHeaders` | Json | Sanitized request headers (signature fields redacted) |
| `rawBody` | String | Raw body string |
| `receivedAt` | DateTime | When received |
| `processedAt` | DateTime? | When processing completed |
| `status` | String | `received`, `processing`, `processed`, `ignored`, `failed` |
| `errorMessage` | String? | Error if processing failed |

Unique: `(provider, providerEventId)` — prevents duplicate processing.

---

### NotificationModel

Owner's editable Python notification script. Deleting the owner cascades models; deleting a model cascades its versions and runs.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `userId` | String | FK → User |
| `name` | String | Display name |
| `description` | String? | Optional description |
| `code` | String | Validated Python subset |
| `isActive` | Boolean | Default `false`; required slots must be bound before activation |
| `visibility` | NotificationModelVisibility | Default `private` |
| `slots` | Json | Default `[]`; key, kind (`account`, `category`, `group`), label, required |
| `bindings` | Json | Default `{}`; slot key → record ID; never published |
| `settings` | Json | Default `{}`; string values published as defaults |
| `sourceVersionId` | String? | FK → NotificationModelVersion; set null when source version is deleted |
| `notifyOnSuccess` | Boolean | Default `false`; never published |
| `notifyOnFailure` | Boolean | Default `true`; never published |
| `notifyOnSkip` | Boolean | Default `false`; never published |
| `createdAt` / `updatedAt` | DateTime | Auto-managed |

Relations: `user`, `sourceVersion` (`InstalledFrom`), `versions` (`PublishedVersions`), `runs`. Indexes: `userId`, `visibility`.

---

### NotificationModelVersion

Immutable published snapshot. Installation copies it into a private, inactive model with empty bindings.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `modelId` | String | FK → NotificationModel; cascade on delete |
| `version` | Int | Incrementing version within the model |
| `name` | String | Published name |
| `description` | String? | Published description |
| `code` | String | Published script |
| `slots` | Json | Published slot definitions |
| `settings` | Json | Published setting defaults; no bindings |
| `createdAt` | DateTime | Auto-managed |

Unique: `(modelId, version)`. Relations: `model` (`PublishedVersions`), `installs` (`InstalledFrom`). Deleting the version leaves installed copies intact with null source tracking.

---

### NotificationRun

Durable queued notification and execution outcome. Transaction creation and the `completed` update commit together.

| Field | Type | Notes |
|---|---|---|
| `id` | String (cuid) | PK |
| `modelId` | String | FK → NotificationModel; cascade on delete |
| `userId` | String | Owner copied at ingest for concurrency/fairness; not a separate FK |
| `status` | NotificationRunStatus | Default `queued` |
| `dedupeKey` | String | Idempotency header or text hash plus ten-minute bucket |
| `text` | String? | Cleared 7 days after terminal `finishedAt` |
| `proposal` | Json? | Validated transaction proposal |
| `reason` | String? | Skip/error reason, at most 500 characters |
| `workerId` | String? | Claiming process ID; not a FK |
| `transactionId` | String? (unique) | FK → Transaction; set null when transaction is deleted |
| `receivedAt` | DateTime | Default `now()` |
| `startedAt` / `finishedAt` | DateTime? | Claim and terminal timestamps |

Unique: `(modelId, dedupeKey)`. Indexes: `(status, userId)`, `(modelId, status, receivedAt)`, `(status, finishedAt)`. Relations: `model`, `transaction`; Transaction has a `notificationRun` back-relation. Terminal runs are deleted after 30 days without deleting their transactions; retention never deletes queued/processing runs.

---

### NotificationWorker

One liveness row per worker process; no model/run foreign keys.

| Field | Type | Notes |
|---|---|---|
| `id` | String | PK; random worker ID per process start |
| `hostname` | String | Worker host |
| `pid` | Int | Process ID |
| `startedAt` | DateTime | Default `now()` |
| `lastSeenAt` | DateTime | Default `now()`; refreshed every 15 s |

Index: `lastSeenAt`. Removed on graceful shutdown; stale rows are deleted after 1 hour. Recovery fails in-flight runs when their worker has not been seen within 2 minutes. See [Notification models](../domains/notifications/notification-models.md).

---

## Key relationships diagram

```
User
 ├── Account (manual or linked to ProviderAccount) → Holding (investment/crypto only) → ManualPricePoint
 │                                                └── CreditCardPeriodOverride (credit cards only)
 ├── Transaction → SharedExpense → SharedExpenseParticipant → SettlementRequest
 ├── Category (personal)
 ├── GroupMember → Group → Category (group)
 │                        └── Transaction (group-scoped)
 ├── ProviderConnection → ProviderAccount → Account
 │                     └── ProviderImportedTransaction → Transaction (on import)
 ├── ProviderWebhookEvent
 ├── Notification
 ├── NotificationModel → NotificationModelVersion
 │                     └── NotificationRun → Transaction
 ├── UserAuthAccount (Google OAuth mapping, Syncfy user mapping)
 └── RefreshToken (session rotation)
```
