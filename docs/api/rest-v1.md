# REST API v1

The `/v1` routes. Authentication, querying, pagination, decimal-string amounts, errors and limits are in the [API overview](README.md).

## Endpoints

Base URL: `${PUBLIC_API_URL}/v1`

| Method | Path | Scope | Notes |
|---|---|---|---|
| GET | `/accounts` | read | each account carries `goalAmount` (decimal string), `goalDate` (`YYYY-MM-DD`) and `goal` (`{ target, targetDate, current, remaining, percent, requiredPerMonth, reached, overdue, partial }` or `null`); see [savings goals](../domains/accounts/README.md#savings-goals). `holdingsValuation.outdatedAsOf` is the oldest time of an outdated quote or rate behind the total, `null` when all of it is current |
| GET | `/accounts/:id/credit-card` | read | billing data of a credit card account; `404` for a non-card or foreign account |
| PATCH | `/accounts/:id/credit-card/periods/:key` | write | `key` is the period's `YYYY-MM`; any of `closingDate`, `dueDate` (`YYYY-MM-DD` or `null` to reset) and `statementAmount` (the bank's payment required to avoid interest, not the minimum payment: decimal string of 0 or more in the card's precision, closed periods only, `null` resets); returns the recomputed period; no transaction is created; `404` for a non-card or foreign account |
| GET | `/accounts/:id/holdings` | read | holdings of an `investment` or `crypto` account with valuations and the aggregate (`currency`, `value`, `status` complete/partial/empty, `missingCount`, `holdingCount`); quantities and prices are exact decimal strings; `404` if not yours |
| PATCH | `/accounts/:id/holdings` | write | atomic change set `{ "upsert": [...], "remove": [ids] }`; an `upsert` item without `id` creates a holding (`kind` `crypto`/`fiat`, `code`, `quantity`; a `stock`/`etf` may add `exchange` (MIC), `quoteCurrency` and `name` from the search, making it provider-linked and automatically priced unless a manual unit price is set), with `id` it updates `quantity` or the manual price (`manualUnitPrice: null` clears it on crypto and linked stock/ETF); unmentioned holdings are untouched; `remove` deletes permanently; responds with the same body as `GET` |
| GET | `/categories` | read | |
| GET | `/categories/budgets` | read | optional `timeZone` and `groupId` (members only, `404` otherwise: the [group budgets](../domains/transactions/categories.md#group-budgets), adding `unbudgeted`, `spending`, `pending` and `timeZone` (the group's own zone; a requested one is ignored), with `currency` `null` while the group has none); `{ month, currency, budgets: [{ categoryId, name, color, currency, limit, spent, remaining, percent, partial }], total, disclosures }` for the current local month (personal budgets add `groupSpending: [{ categoryId, name, color, groupId, groupName, currency, spent, partial }]`, your own net expense per Group category, without limits); `spent` equals `/reports/by-category`; `total` (with its own `percent`) is `null` without a single shared currency; `limit`, `spent` and `remaining` are decimal strings (`percent` is a number); a figure with `partial: true` leaves out amounts that had no exchange rate and says so in `note`, which also says when an outdated price was used; `spent` (also in `groupSpending`, `unbudgeted` and `spending`) is `null`, with `remaining` and `percent`, when nothing could be converted: unknown, never zero; MCP `list_budgets` |
| GET | `/transactions` | read | paginated, see [Querying and pagination](README.md#querying-and-pagination) |
| GET | `/transactions/summary` | read | same `query` as the list |
| GET | `/transactions/:id` | read | `404` if not yours |
| POST | `/transactions` | write | `201`, body as in the web API; a `groupId` you are not a member of answers `404`, identical to a nonexistent group (also MCP `create_transaction`) |
| PUT | `/transactions/:id` | write | body as in the web API |
| DELETE | `/transactions/:id` | write | `204`; irreversible; removes only the caller's transaction and own notifications about it. A linked shared expense survives with `originTransactionDeleted: true` and `transaction: null`; shares, payments and settlements are unchanged |
| DELETE | `/accounts/:id` | write | `204`; irreversible, same as the web app: its transactions are kept but lose their account link (a transfer loses that leg's account), its holdings are deleted, imported-transaction and provider-account links are cleared. Income on a deleted credit card is returned with `fromDeletedCard: true` (read-only) and is still not counted as income; `creditCardCredits` still includes it (and transfers into the card, also returned with `fromDeletedCard: true`), and on such an unlinked row an explicit `creditCardKind: null` is ignored. Assigning it an account (for a transfer, a destination) or changing its type clears the mark. Its transactions are returned with `deletedAccountCurrency` (read-only), the currency their applied amount was in, so reports keep counting that amount. An account referenced by transactions (either transfer leg) or holdings is refused with `409` and `{ message, transactionCount, holdingCount }` unless the request carries `?confirm=true`; an unreferenced account deletes without it. The count and delete are one atomic step. Prefer `POST /accounts/:id/archive` |
| DELETE | `/categories/:id` | write | `204`; irreversible, same as the web app: its transactions are kept but become uncategorized; group categories need group admin |
| POST | `/accounts` | write | `201` |
| PUT | `/accounts/:id` | write | partial body; `goalAmount` (decimal string) and `goalDate` (`YYYY-MM-DD`) set the savings goal, `null` clears; `400` on a credit card or for a date without an amount |
| POST | `/accounts/:id/archive` | write | idempotent |
| POST | `/accounts/:id/restore` | write | idempotent |
| POST | `/categories` | write | `201` |
| PUT | `/categories/:id` | write | partial body; `monthlyBudget` (decimal string, `null` clears) sets the monthly limit of an active personal expense category; a group category `monthlyBudget` also needs `monthlyBudgetCurrency` (`409` when it is not the group currency; optional and checked the same way for a personal limit) |
| POST | `/categories/:id/archive` | write | idempotent |
| POST | `/categories/:id/restore` | write | idempotent |
| GET | `/debts` | read | each list capped at 100 rows, `totals` has the full counts |
| GET | `/reports/asset-allocation` | read | `currency` only; returns `{ currency, total, partial, rows: [{ kind, value, percent }], excluded, stale, accountsWithoutHoldings, oldestPriceAt }` for current holdings (no bank balances) at the latest stored or entered prices, `oldestPriceAt` dating the oldest one used; `excluded` names what a partial total leaves out, `stale` lists what uses a price that is not current as `{ name, asOf }` (same data as MCP `get_report` type `asset_allocation`) |
| GET | `/reports/recurring-expenses` | read | `currency`, `timeZone`; returns `{ currency, monthlyEstimate, partial, truncated, excluded, disclosures, pricesAsOf, items: [{ name, category, currency, amount, occurrences, lastDate, inEstimate }] }`, an estimate from the last 12 months; `amount` is the latest full charge, shared expenses included and settlement records left out (same data as MCP `get_report` type `recurring_expenses`; see [the rule](../domains/reports.md#recurring-expenses)) |
| GET | `/reports/summary`, `/reports/by-category`, `/reports/monthly-cashflow` | read | report filters as query params; `monthly-cashflow` returns `{ cashflow, currency, partial }`, `partial: true` when more than 100,000 transactions matched and only the oldest were used (the same field is returned over `/v1` and MCP `get_report`, which adds a `note`). The summary's `currentBalance` is gross income minus gross expenses over the filtered period, not an account balance. Net figures (here, in budgets and over MCP) count the user's [own share](../domains/reports.md#shared-expenses), and no figure counts a [settlement record](../domains/reports.md#settlement-records) (`isSettlement`). Transactions accept `isSettlement` on create and update (`400` on a transfer, a shared record or a locked mark); `GET /transactions/:id` adds `settlementMarkLocked`. The summary's `totalIncomeOffsets` is gross minus net income. Report, budget and group summary figures in the currency of the account a transaction was applied to count its stored applied amount (`accountAmount`; `destinationAmount` into a card) instead of converting at the current rate, and accepted shares of your own record are prorated to it |
| GET | `/reports/category-records` | read | report filters plus `categoryId` (omitted: Uncategorized) and `limit` (rows per line, default 20); `{ categoryId, currency, total, partial, excluded, disclosures, pricesAsOf, lines: [{ key, subtotal, partial, count, rows }] }` (`subtotal` and `total` are `null` when nothing could be converted; a row has `outdated`) with `key` `expenses`, `refunds`, `othersShares` or `ownShares`; see [category records](../domains/reports.md#category-records) |
| GET | `/currencies` | read | |
| GET | `/currencies/rate?from=USD&to=MXN` | read | `502` `Price unavailable for <code>` while a needed crypto price is outdated or not published |
| GET | `/currencies/securities?q=AAPL` | read | searches stocks and ETFs (`q` 1-20 characters, 30 requests per user per minute); returns `{ "available", "results": [{ "symbol", "name", "exchange", "micCode", "country", "currency", "type" }] }` with `type` `stock` or `etf`; `available: false` with no results when search is not configured, failed or out of credits |
| GET | `/notifications` | read | 50 newest |
| GET | `/notifications/unread-count` | read | `{ count }`, all unread |
| PATCH | `/notifications/:id/read` | write | `404` if not yours; idempotent |
| PATCH | `/notifications/read-all` | write | `204`; only your notifications |
| GET | `/me` | read | your private profile including email, nickname, username and identityVisibility (no password hash) |
| PATCH | `/me` | write | only `name`, `preferredCurrency` and `timeZone` (an IANA name; null clears either); at least one required; email, password and plan cannot be changed |
| GET | `/imported-transactions` | read | capped at 100 rows, `total` is the full count; an optional offset `pagination` in `query` (positive integers, page size up to 10,000) returns only that page with the same `total` |
| PATCH | `/imported-transactions/:id` | write | `{ categoryId }` (null clears); pending rows only, category type must match the row's direction (`400` otherwise) |
| POST | `/imported-transactions/:id/ignore`, `/:id/unignore` | write | pending to ignored and back; `400` if the row is in the wrong status |
| POST | `/imported-transactions/:id/import` | write | `201`; creates a real transaction from a pending row (optional `{ categoryId }`; a category must exist, `400` otherwise); not undoable except by deleting the transaction |
| POST | `/imported-transactions/batch-ignore`, `/batch-unignore`, `/batch-import` | write | body `{ selection: { mode: "ids", ids: [1..50] } }` (+ `categoryId` for import); the web app's `filtered` mode is rejected (`400`). Validation is all-or-nothing: one bad row gives `400` with per-row `errors` and nothing changes. An id that does not exist or is not yours fails the whole batch with `400` and an identical per-id `errors` entry (not `404`), and nothing changes. Batch import creates all transactions in one database transaction, so a failed write rolls back the whole batch |
| GET | `/groups`, `/groups/:id` | read | groups you belong to; detail includes members and `summary` (your income and expenses in the group; refunds and other offset income reduce expenses; card credits are not income); `404` if not a member |
| GET | `/shared-expenses`, `/shared-expenses/:id` | read | where you are owner or participant; list capped at 100 rows, `total` is the full count |
| GET | `/users/search?q=&limit=` | read | `q` min 3 chars, `limit` max 10; matches exact username first, then case-insensitive username or nickname prefix, returns `{ id, username, nickname, displayName }`; excludes the caller and blocks in either direction; shares the web per-user limiter; MCP `search_users` |
| POST | `/groups` | write | `201`; you become admin; optional `currency` |
| PUT | `/groups/:id` | write | group admin only; affects all members; optional `currency` ([group currency](../domains/sharing/README.md#group-currency)) |
| POST | `/groups/:id/archive`, `/groups/:id/restore` | write | group admin only; idempotent |
| POST | `/groups/:id/members` | write | body `{userId}`; group admin only; `404` non-admin/non-member, `409` already a member, `400` self, unknown user, archived group or a block between you and the target (either direction); the target is notified and gains category access; MCP `add_group_member` |
| POST | `/groups/:id/categories` | write | body `{name, type, color?}`; group admin only; MCP `create_group_category` |
| PATCH | `/groups/:id/members/:userId` | write | body `{role: "admin"\|"member"}`; `200` `{member}`; group admin only (`404` non-admin/non-member or unknown member), `409` when demoting the last admin; audited `group.update_member_role`; MCP `update_group_member_role` |
| DELETE | `/groups/:id/members/:userId` | write | `204`; leave yourself, or remove a member as admin; revokes group-category access; `409` when the member is the last admin (promote another admin, or archive the group); MCP `remove_group_member` |
| POST | `/shared-expenses` | write | `201`; any owned non-transfer transaction, with any existing non-blocked app user or manual participant; Group membership is not required; app-user shares are proposed and participants notified |
| POST | `/debts/:id/settlement-request` | write | `201`; debtor only; notifies the creditor |
| POST | `/debts/settlement-requests/batch` | write | `201`; body `{ requests: [1..50] }` of settlement-request bodies plus `debtId`; debtor only, entries run in order (audited `settlement.requestBatch`; MCP `request_settlements_batch`); more than 50 entries is `400` |
| POST | `/debts/:id/settle` | write | creditor only (`404` for the debtor and strangers); marks the debt paid without a request, no transactions are created, and notifies the debtor; `409` "please retry" when, after 3 automatic attempts, a concurrent approval, reversal or deletion won the race (audited `debt.settle`; MCP `settle_debt_directly`) |
| POST | `/settlements/approve/batch` | write | body `{ approvals: [1..50] }`; creditor only; each entry is approved atomically and failures are reported per entry in `results` (`statusCode` `404` for entries the caller does not hold as creditor) (audited `settlement.approveBatch`; MCP `approve_settlements_batch`); more than 50 entries is `400` |
| PUT | `/shared-expenses/:id` | write | owner only; same body and per-participant errors as the web app's `PUT /shared-expenses/:id` (audited `sharedExpense.update`; MCP `update_shared_expense`) |
| GET | `/settlements/:id/approval-preview` | read | creditor only while pending (`404` otherwise, `409` once approved or withdrawn); optional query `accountId`, `accountAmount`, `categoryId`, `expenseOffsetCategoryId`; returns `{ preview }` with the creditor's own income transaction, the debtor's expense as amount/currency only, the debt before/after and `blockers`; writes nothing |
| POST | `/settlements/:id/withdraw` | write | sender only while pending; status becomes `withdrawn` and the creditor is notified; no transaction or debt change; `404` for anyone else, `409` once resolved (audited `settlement.withdraw`) |
| POST | `/settlements/:id/approve`, `/settlements/:id/reject` | write | creditor only while pending; approve automatically writes both users' transactions atomically; `409` when already approved or changed concurrently (retry); a request above the remaining balance is `400` naming the balance; responses omit the counterparty's account, category and transaction ids (REST only, no MCP tool) |
| DELETE | `/settlements/:id` | write | hides the settlement from the caller's own history (either party; audited `settlement.delete`, MCP `delete_settlement`: the names now mean hide); never changes the debt, balances or transactions and notifies nobody; idempotent; `404` for a non-party, `409` for a pending request or while a reversal is open |
| POST | `/settlements/:id/reversal` | write | `201`; body `{ removeMyTransaction: boolean }` (required); either party of an applied settlement asks the other to reverse it; nothing changes until approval (audited `settlementReversal.request`; MCP `request_settlement_reversal`); `409` when not applied or an attempt is open |
| POST | `/settlement-reversals/:id/approve` | write | counterparty only (`404` for anyone else, including the requester); body `{ removeMyTransaction, ownTransactionUpdatedAt? }` (the version is required when consenting); marks the settlement `reversed`, restores the debt and removes only verified, consented transactions; returns `{ reversal, message, debt }` (audited `settlementReversal.approve`; MCP `approve_settlement_reversal`) |
| POST | `/settlement-reversals/:id/reject`, `/settlement-reversals/:id/cancel` | write | reject: counterparty; cancel: requester; `404` for anyone else, `409` once resolved (audited `settlementReversal.reject|cancel`; MCP `reject_settlement_reversal`, `cancel_settlement_reversal`) |
| GET | `/settlement-reversals` | read | the caller's attempts (either party), newest first, `?status=&page=` (50 per page); only the caller's own side of each outcome is shown (MCP `list_settlement_reversals`) |
| DELETE | `/shared-expenses/:id` | write | owner only (audited `sharedExpense.delete`; MCP `delete_shared_expense`); removes the expense, shares and settlements regardless of payments and notifies participants; never touches any transaction; `404` for anyone else |

| POST | `/shared-expenses/:id/accept`, `/shared-expenses/:id/reject` | write | respond only to your proposed share; optional body `{ participantId, categoryId }` (`categoryId`, accept only: your own category for the share, `null` to clear; on an accepted share it only changes the category) answers one allocation line only, otherwise every proposed line of yours on that expense; 404 for other callers, 400 for an already answered share; notifies owner (MCP `accept_shared_expense`/`reject_shared_expense` take the same optional `participantId`) |
| GET | `/users/blocks` | read | `{ blocks }`, only your blocks with public identities |
| POST | `/users/blocks` | write | `{ userId }`, 201 `{ block }`; idempotent, 400 for self/unknown user |
| DELETE | `/users/blocks/:userId` | write | 204; idempotent; rejected shares stay rejected |

Other users in search, members, shared expenses, debts and settlements appear only as `{ id, username, nickname, displayName }`; nickname is optional, non-unique and always public when set; email and phone are private. Labels join nickname and visible displayName with ` · ` followed by ` (@username)`, or show `@username` alone. Identity visibility governs only displayName. Group member addition returns the same public identity within the member record. Non-member participants receive no Group data or private transaction fields. Debts count accepted shares only; `awaitingAcceptance` and owner-only `rejectedShares` remain separate and excluded from totals. Blocking hides discovery in both directions, refuses Group member addition in both directions, rejects the blocker's pending proposals from the blocked owner, and suppresses future invitations/notifications without changing accepted obligations or membership.

`PATCH /me` does not edit nickname, username or identityVisibility; use the web Profile. Username availability remains web-only. All consent and blocking writes require write scope and emit one audit entry.

Creating records is not idempotent, so retrying a failed `POST` may create a duplicate; transactions are the exception when sent with an [idempotency key](#create-a-transaction). Group delete is not available (`404`). Every batch is capped at 50 entries. Acting as a counterparty (approving your own request, a debtor approving or rejecting) is always `404`: credentials act only as their own user.

Request bodies and responses are identical to the internal `/transactions`, `/accounts` and `/categories` routes. Another user's ids behave like missing ones (`404`).

## Create a transaction

```bash
curl -X POST "$PUBLIC_API_URL/v1/transactions" \
  -H "Authorization: Bearer $FL_KEY" -H "Content-Type: application/json" \
  -d '{"name":"Coffee","amount":"4.5","type":"expense","date":"2024-01-15","accountId":"<id>","categoryId":"<id>"}'
```

`date` is a UTC or offset datetime, or a bare `YYYY-MM-DD` that is stored as 12:00 local on that date in the effective time zone: the optional `timeZone` body field (IANA name), else the profile zone (`PATCH /me`), else UTC. Send a datetime when the time matters; the response returns the stored instant. Bare `dateFrom`/`dateTo` filters on reports and the `date` conditions of `GET /transactions` are whole local days in the same zone (reports accept a `timeZone` query parameter); a datetime `dateTo` is exclusive.

The body is validated by the same schema as the web app, so optional fields such as shared-expense data are accepted too.

**Safe retries.** Send an optional `Idempotency-Key` header (1 to 128 characters, else `400`), unique per intended transaction; `POST /transactions` accepts it too, and MCP `create_transaction` takes it as `idempotencyKey`.

- Repeating a key with the same body creates nothing and answers `201` with the original transaction as it is now.
- Repeating a key with a different body answers `409`.
- Keys are per user, shared by all of that user's credentials and the three surfaces.
- A key is kept as long as its transaction: deleting the transaction frees it. A rejected create does not use it up.
- Without the header nothing changes.

## Archived records in relationship fields

Transaction `categoryId`/`expenseOffsetCategoryId`, staged imported-transaction `categoryId`, provider-account links and notification model bindings accept a value equal to the stored one even when that record is archived; a new or changed link to an archived record is `400`.

## Holding instruments and valuation

Investment accounts accept `crypto`, `fiat`, `stock`, `etf`, and `other`; crypto accounts accept only `crypto` (400 with a `kind` field error otherwise). Every holding returns nullable `code`, `name`, `unit`, `exchange`, `quoteCurrency` and `marketQuote` (the shared Twelve Data quote of a provider-linked stock/ETF, or the Binance price behind a crypto holding, with `provider`, `price`, `currency`, `quotedAt`, `checkedAt`, `stale` and `failureReason`, else `null`; a crypto price is `stale` once it is over two minutes old), exact decimal strings for quantity and prices, and a `valuation` with source, price currency, timestamp, value and missing reason. `valuation.outdatedRateAsOf` is present only when the value was converted with an outdated rate: when that rate was fetched. The account aggregate `valuation.outdatedAsOf` is the oldest such time, or the time of an outdated quote a holding is valued from, and `null` when all of it is current. `other` requires a name (80 characters maximum), forbids code, and permits a unit (20 characters maximum). Stock/ETF codes are tickers of up to 15 letters, digits, dots or dashes. A stock/ETF with an `exchange` is priced automatically from a stored quote unless a manual price is set; without one it requires a manual unit price. Reads never call the provider. Crypto codes have 2–10 letters/digits and cannot be fiat ISO codes; USDT is crypto.

Fiat uses cash at par. Crypto uses Binance automatically unless manually priced. Stock, ETF and other require a manual price with its currency on create; it cannot be cleared. Only crypto accepts `manualUnitPrice: null` to resume automatic pricing. Manual prices convert through the existing exchange rates. Cash and the USDT identity quote have no valuation timestamp.

Every account in `GET /accounts`, `GET /v1/accounts` and MCP `list_accounts` (archived accounts included) includes `transactionCount`, the transactions referencing it as either transfer leg (the web delete dialog shows it; `DELETE` still enforces the confirmation). `GET /accounts` returns non-null `holdingsValuation` for investment/crypto, including value zero and status `empty` without holdings; other types return null. Known values are summed exactly and rounded once. Missing prices make the known subtotal `partial`. These account types never use ledger balance in totals or net worth. The holdings aggregate has no `netDeposited` field.

Incompatible stored holdings in crypto accounts remain readable and valued; updates return 400, removal is allowed. Changing investment to crypto requires removing all non-crypto holdings; crypto to investment is allowed. Removing holdings is required before changing to a non-holding account type. `/v1` and MCP reuse these rules. An account type change and a holdings edit are serialized against each other (Serializable transactions), so a concurrent pair cannot violate these rules. A lost race answers `409` asking the caller to retry: `PUT /accounts/:id` (when the body changes `type`) returns it immediately, while `PATCH /accounts/:id/holdings` retries up to three times first. Retrying is safe, and the retry gets the normal `400` if the new account type no longer allows the edit. `update_account` and `update_holdings` over MCP return the same error text.

## Outdated and missing exchange rates

These rules hold for the internal routes, `/v1` and MCP. Saving a transaction never fails for a missing price: `exchangeRate` and `amountInPreferredCurrency` are both `null` when there is no current one, and `POST`/`PUT /transactions` accept an optional decimal-string `amountInPreferredCurrency` to set the value by hand (the rate is derived from it; `400` with that field when it has too many decimals, has another sign than `amount`, differs from it in the same currency or gives a rate out of range). `GET /transactions/summary` and MCP `get_transaction_summary` add `partial`, `excluded` and `disclosures` for records left out because they have no value or no rate.

`valueCurrency` is the currency of `amountInPreferredCurrency`; `null` with a value means it is unknown. `POST`/`PUT /transactions` accept it with a hand-entered value (default: the preferred currency, except that an update repeating the stored number keeps its currency; ignored without a value). The summary returns `currency` (the preferred one, else USD) and `estimated` (values in another or unknown currency were converted at current rates); an outdated rate adds `stale_prices` to `disclosures` and `pricesAsOf`. Filtering and sorting by `amountInPreferredCurrency` compare in that currency; cursor pagination is not supported with that sort.

Reads do not fail for a missing rate:

- `currentBalanceInPreferredCurrency` (accounts) and `outstandingAmountInPreferredCurrency` (debts) can be `null`, with `rateStatus: "unavailable"`; `rateStatus: "outdated"` marks a value from an old price. Without either, `rateStatus` is absent. `rateAsOf` (ISO time) says when the price or exchange rate used was fetched.
- Debt person balances, the group `summary`, category records and the three report responses have `partial`, `excluded` (currency codes left out of the totals) and `disclosures` (`rates_missing`, `stale_prices`; the group `summary`, the three report responses and the overview also `deleted_account_currency_unknown`, as do category records and `disclosures` of `/categories/budgets`, personal and group), and `pricesAsOf` (when the oldest price or exchange rate used was fetched; absent when none was needed). The financial overview's `netWorth` has `pricesAsOf` too. In `monthly-cashflow`, `partial` is also true when rows were cut off, with `excluded` empty.

## Account contributions

Every account in `GET /accounts`, `GET /v1/accounts` and MCP `list_accounts` includes `contributions`. It is `null` except for investment and crypto accounts, where it has this shape:

```json
{"currency":"USD","incoming":"250.00","outgoing":"30.00","net":"220.00","transferCount":2,"excludedCount":0}
```

Amounts are decimal strings in the account currency, rounded to its minor units from recorded native transfer amounts without current-rate revaluation. Incoming uses `destinationAmount`; outgoing uses fee-inclusive `accountAmount`. Self-transfers, income, expenses and initial balances are excluded. Missing recorded amounts increment `excludedCount` and are omitted; `transferCount` counts included transfers, including those whose counterpart account was deleted. Edits and deletions are reflected on read. This field is informational and does not affect `holdingsValuation`, totals or net worth.
