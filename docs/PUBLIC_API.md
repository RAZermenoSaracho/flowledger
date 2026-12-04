# Public REST API (`/v1`)

A small, key-authenticated HTTP surface over your own personal-finance data. Everything not listed here returns `404` (deny by default). `DELETE` exists for transactions, accounts and categories and behaves exactly like the web app's delete (see the table); prefer archiving.

## Authentication

Create a personal API key in the web app (Settings, API keys). Send it on every request:

```
Authorization: Bearer fl_...
```

Only API keys are accepted. Web-session tokens, revoked, expired or unknown keys get `401`.

| Scope | Allows |
|---|---|
| `read` | all `GET` routes |
| `write` | `POST`, `PUT` and `DELETE` (also satisfies `read`) |

A key lacking the scope gets `403` (checked before body validation).

## Endpoints

Base URL: `${PUBLIC_API_URL}/v1`

| Method | Path | Scope | Notes |
|---|---|---|---|
| GET | `/accounts` | read | |
| GET | `/accounts/:id/credit-card` | read | billing data of a credit card account; `404` for a non-card or foreign account |
| GET | `/accounts/:id/holdings` | read | holdings of an `investment` or `crypto` account with valuations and the aggregate (`currency`, `value`, `status` complete/partial/empty, `missingCount`, `holdingCount`); quantities and prices are exact decimal strings; `404` if not yours |
| PATCH | `/accounts/:id/holdings` | write | atomic change set `{ "upsert": [...], "remove": [ids] }`; an `upsert` item without `id` creates a holding (`kind` `crypto`/`fiat`, `code`, `quantity`; a `stock`/`etf` may add `exchange` (MIC), `quoteCurrency` and `name` from the search, making it provider-linked and automatically priced unless a manual unit price is set), with `id` it updates `quantity` or the manual price (`manualUnitPrice: null` clears it on crypto and linked stock/ETF); unmentioned holdings are untouched; `remove` deletes permanently; responds with the same body as `GET` |
| GET | `/categories` | read | |
| GET | `/transactions` | read | paginated, see below |
| GET | `/transactions/summary` | read | same `query` as the list |
| GET | `/transactions/:id` | read | `404` if not yours |
| POST | `/transactions` | write | `201`, body as in the web API |
| PUT | `/transactions/:id` | write | body as in the web API |
| DELETE | `/transactions/:id` | write | `204`; irreversible; removes only the caller's transaction and own notifications about it. A linked shared expense survives with `originTransactionDeleted: true` and `transaction: null`; shares, payments and settlements are unchanged |
| DELETE | `/accounts/:id` | write | `204`; irreversible, same as the web app: no guards, its transactions are kept but lose their account link (a transfer loses that leg's account), imported-transaction and provider-account links are cleared |
| DELETE | `/categories/:id` | write | `204`; irreversible, same as the web app: its transactions are kept but become uncategorized; group categories need group admin |
| POST | `/accounts` | write | `201` |
| PUT | `/accounts/:id` | write | partial body |
| POST | `/accounts/:id/archive` | write | idempotent |
| POST | `/accounts/:id/restore` | write | idempotent |
| POST | `/categories` | write | `201` |
| PUT | `/categories/:id` | write | partial body |
| POST | `/categories/:id/archive` | write | idempotent |
| POST | `/categories/:id/restore` | write | idempotent |
| GET | `/debts` | read | each list capped at 100 rows, `totals` has the full counts |
| GET | `/reports/summary`, `/reports/by-category`, `/reports/monthly-cashflow` | read | report filters as query params |
| GET | `/currencies` | read | |
| GET | `/currencies/rate?from=USD&to=MXN` | read | |
| GET | `/currencies/securities?q=AAPL` | read | searches stocks and ETFs (`q` 1-20 characters, 30 requests per user per minute); returns `{ "available", "results": [{ "symbol", "name", "exchange", "micCode", "country", "currency", "type" }] }` with `type` `stock` or `etf`; `available: false` with no results when search is not configured, failed or out of credits |
| GET | `/notifications` | read | 50 newest |
| GET | `/notifications/unread-count` | read | `{ count }`, all unread |
| PATCH | `/notifications/:id/read` | write | `404` if not yours; idempotent |
| PATCH | `/notifications/read-all` | write | `204`; only your notifications |
| GET | `/me` | read | your private profile including email, nickname, username and identityVisibility (no password hash) |
| PATCH | `/me` | write | only `name` and `preferredCurrency` (null clears it); at least one required; email, password and plan cannot be changed |
| GET | `/imported-transactions` | read | capped at 100 rows, `total` is the full count; an optional offset `pagination` in `query` (positive integers, page size up to 10,000) returns only that page with the same `total` |
| PATCH | `/imported-transactions/:id` | write | `{ categoryId }` (null clears); pending rows only, category type must match the row's direction (`400` otherwise) |
| POST | `/imported-transactions/:id/ignore`, `/:id/unignore` | write | pending to ignored and back; `400` if the row is in the wrong status |
| POST | `/imported-transactions/:id/import` | write | `201`; creates a real transaction from a pending row (optional `{ categoryId }`; a category must exist, `400` otherwise); not undoable except by deleting the transaction |
| POST | `/imported-transactions/batch-ignore`, `/batch-unignore`, `/batch-import` | write | body `{ selection: { mode: "ids", ids: [1..50] } }` (+ `categoryId` for import); the web app's `filtered` mode is rejected (`400`). Validation is all-or-nothing: one bad row gives `400` with per-row `errors` and nothing changes. An id that does not exist or is not yours fails the whole batch with `400` and an identical per-id `errors` entry (not `404`), and nothing changes. Batch import creates all transactions in one database transaction, so a failed write rolls back the whole batch |
| GET | `/groups`, `/groups/:id` | read | groups you belong to; detail includes members; `404` if not a member |
| GET | `/shared-expenses`, `/shared-expenses/:id` | read | where you are owner or participant; list capped at 100 rows, `total` is the full count |
| GET | `/users/search?q=&limit=` | read | `q` min 3 chars, `limit` max 10; matches exact username first, then case-insensitive username or nickname prefix, returns `{ id, username, nickname, displayName }`; excludes the caller and blocks in either direction; shares the web per-user limiter; MCP `search_users` |
| POST | `/groups` | write | `201`; you become admin |
| PUT | `/groups/:id` | write | group admin only; affects all members |
| POST | `/groups/:id/archive`, `/groups/:id/restore` | write | group admin only; idempotent |
| POST | `/groups/:id/members` | write | body `{userId}`; group admin only; `404` non-admin/non-member, `409` already a member, `400` self, unknown user or archived group; the target is notified and gains category access; MCP `add_group_member` |
| POST | `/groups/:id/categories` | write | body `{name, type, color?}`; group admin only; MCP `create_group_category` |
| DELETE | `/groups/:id/members/:userId` | write | `204`; leave yourself, or remove a member as admin; revokes group-category access |
| POST | `/shared-expenses` | write | `201`; any owned non-transfer transaction, with any existing non-blocked app user or manual participant; Group membership is not required; app-user shares are proposed and participants notified |
| POST | `/debts/:id/settlement-request` | write | `201`; debtor only; notifies the creditor |
| POST | `/debts/settlement-requests/batch` | write | `201`; body `{ requests: [1..50] }` of settlement-request bodies plus `debtId`; debtor only, entries run in order (audited `settlement.requestBatch`; MCP `request_settlements_batch`); more than 50 entries is `400` |
| POST | `/debts/:id/settle` | write | creditor only (`404` for the debtor and strangers); marks the debt paid without a request, no transactions are created, and notifies the debtor (audited `debt.settle`; MCP `settle_debt_directly`) |
| POST | `/settlements/approve/batch` | write | body `{ approvals: [1..50] }`; creditor only; each entry is approved atomically and failures are reported per entry in `results` (`statusCode` `404` for entries the caller does not hold as creditor) (audited `settlement.approveBatch`; MCP `approve_settlements_batch`); more than 50 entries is `400` |
| PUT | `/shared-expenses/:id` | write | owner only; same body and per-participant errors as the web app's `PUT /shared-expenses/:id` (audited `sharedExpense.update`; MCP `update_shared_expense`) |
| GET | `/settlements/:id/approval-preview` | read | creditor only while pending (`404` otherwise, `409` once approved); optional query `accountId`, `accountAmount`, `categoryId`, `expenseOffsetCategoryId`; returns `{ preview }` with the creditor's own income transaction, the debtor's expense as amount/currency only, the debt before/after and `blockers`; writes nothing |
| POST | `/settlements/:id/approve`, `/settlements/:id/reject` | write | creditor only while pending; approve automatically writes both users' transactions atomically; `409` when already approved or changed concurrently; a request above the remaining balance is `400` naming the balance; responses omit the counterparty's account, category and transaction ids (REST only, no MCP tool) |
| DELETE | `/settlements/:id` | write | hides the settlement from the caller's own history (either party; audited `settlement.delete`, MCP `delete_settlement`: the names now mean hide); never changes the debt, balances or transactions and notifies nobody; idempotent; `404` for a non-party, `409` for a pending request or while a reversal is open |
| POST | `/settlements/:id/reversal` | write | `201`; body `{ removeMyTransaction: boolean }` (required); either party of an applied settlement asks the other to reverse it; nothing changes until approval (audited `settlementReversal.request`; MCP `request_settlement_reversal`); `409` when not applied or an attempt is open |
| POST | `/settlement-reversals/:id/approve` | write | counterparty only (`404` for anyone else, including the requester); body `{ removeMyTransaction, ownTransactionUpdatedAt? }` (the version is required when consenting); marks the settlement `reversed`, restores the debt and removes only verified, consented transactions; returns `{ reversal, message, debt }` (audited `settlementReversal.approve`; MCP `approve_settlement_reversal`) |
| POST | `/settlement-reversals/:id/reject`, `/settlement-reversals/:id/cancel` | write | reject: counterparty; cancel: requester; `404` for anyone else, `409` once resolved (audited `settlementReversal.reject|cancel`; MCP `reject_settlement_reversal`, `cancel_settlement_reversal`) |
| GET | `/settlement-reversals` | read | the caller's attempts (either party), newest first, `?status=&page=` (50 per page); only the caller's own side of each outcome is shown (MCP `list_settlement_reversals`) |
| DELETE | `/shared-expenses/:id` | write | owner only (audited `sharedExpense.delete`; MCP `delete_shared_expense`); removes the expense, shares and settlements regardless of payments and notifies participants; never touches any transaction; `404` for anyone else |

| POST | `/shared-expenses/:id/accept`, `/shared-expenses/:id/reject` | write | respond only to your proposed share; optional body `{ participantId }` answers one allocation line only, otherwise every proposed line of yours on that expense; 404 for other callers, 400 for an already answered share; notifies owner (MCP `accept_shared_expense`/`reject_shared_expense` take the same optional `participantId`) |
| GET | `/users/blocks` | read | `{ blocks }`, only your blocks with public identities |
| POST | `/users/blocks` | write | `{ userId }`, 201 `{ block }`; idempotent, 400 for self/unknown user |
| DELETE | `/users/blocks/:userId` | write | 204; idempotent; rejected shares stay rejected |

Other users in search, members, shared expenses, debts and settlements appear only as `{ id, username, nickname, displayName }`; nickname is optional, non-unique and always public when set; email and phone are private. Labels join nickname and visible displayName with ` · ` followed by ` (@username)`, or show `@username` alone. Identity visibility governs only displayName. Group member addition returns the same public identity within the member record. Non-member participants receive no Group data or private transaction fields. Debts count accepted shares only; `awaitingAcceptance` and owner-only `rejectedShares` remain separate and excluded from totals. Blocking hides discovery in both directions, rejects the blocker's pending proposals from the blocked owner, and suppresses future invitations/notifications without changing accepted obligations or membership.

`PATCH /me` does not edit nickname, username or identityVisibility; use the web Profile. Username availability remains web-only. All consent and blocking writes require write scope and emit one audit entry.

Creating records is not idempotent: retrying a failed `POST` may create a duplicate. Group delete is not available (`404`). Every batch is capped at 50 entries. Acting as a counterparty (approving your own request, a debtor approving or rejecting) is always `404`: credentials act only as their own user.

Request bodies and responses are identical to the internal `/transactions`, `/accounts` and `/categories` routes. Another user's ids behave like missing ones (`404`).

## Querying and pagination

List and summary routes take a `query` parameter holding a JSON-encoded expression:

```bash
curl -G "$PUBLIC_API_URL/v1/transactions" \
  -H "Authorization: Bearer $FL_KEY" \
  --data-urlencode 'query={"where":{"field":"type","op":"=","value":"expense"},"pagination":{"kind":"offset","page":2,"pageSize":25}}'
```

`GET /v1/transactions` returns at most 100 rows: with no pagination it returns page 1 of 50; a `pageSize` above 100 is reduced to 100; `pageSize < 1`, non-`offset` pagination or malformed JSON return `400`. `meta` reports the total and page count.

## Create a transaction

```bash
curl -X POST "$PUBLIC_API_URL/v1/transactions" \
  -H "Authorization: Bearer $FL_KEY" -H "Content-Type: application/json" \
  -d '{"name":"Coffee","amount":"4.5","type":"expense","date":"2024-01-15","accountId":"<id>","categoryId":"<id>"}'
```

The body is validated by the same schema as the web app, so optional fields such as shared-expense data are accepted too.

## Breaking: decimal-string amounts

Native amounts are decimal strings on the web API, `/v1` and MCP, in requests and responses. This replaces JSON numbers.

- **Strings, in and out:** `amount`, `accountAmount`, `destinationAmount`, `feeAmount`, `initialBalance`, `currentBalance`, `SettlementRequest.amount`, `debtorAccountAmount` and the imported-transaction `amount`. Format: `^-?\d{1,12}(\.\d{1,18})?$`, no exponent. Preferred-currency valuations, report totals and debt figures stay JSON numbers.
- **Numbers rejected:** a JSON number, an exponent or a non-numeric string returns `400` naming the field.
- **Precision per currency:** ISO 4217 codes allow their minor units (USD/MXN 2, JPY 0, KWD 3); any other code (crypto) allows 18 decimals. At most 12 integer digits. Excess precision is rejected, never rounded.
- **Cross-currency writes state the applied amount:** when the execution currency differs from the account's, send `accountAmount`; for a transfer whose destination currency differs from the source amount's, send `destinationAmount`. Omitting it returns `400` naming the field. Equal currencies need none, and a differing value is rejected. The server never derives one from a current rate; use `GET /v1/currencies/rate` (MCP `get_exchange_rate`) for a suggestion. An update that changes the amount, currency, type or an account restates them.
- **Fee:** `feeAmount` and `feeCurrency` are sent together or not at all; `feeCurrency` is the source amount's currency or the destination account's. `null` for both clears it. A fee is detail only: it is not subtracted again and is not an expense.
- **Settlements:** `accountAmount` on a request (debtor) or approval (creditor) is required when the chosen account's currency differs from the debt's, and rejected if it differs when the currencies are equal.
- **Batch import:** `POST /imported-transactions/batch-import` rejects rows whose currency differs from the account's (`400`, nothing changes); import those one at a time with `accountAmount`.
- **Sharing:** shared expenses and settlements work in any currency, including crypto. Share and settlement amounts are decimal strings with at most the currency's decimals.

## Errors and limits

Errors are JSON: `{ "message": "...", "issues"?: ... }` with status `400`, `401`, `403`, `404`, `429` or `500`. Validation failures use `message: "Validation failed"`. Error bodies never echo your key.

All `/v1` traffic (including unauthenticated) shares a rate limiter, keyed by key hash or IP: 120 requests per minute. Exceeding it returns `429`; see the `RateLimit-*` response headers.

Every `POST`/`PUT`/`DELETE` is written to the server audit log (user, key id, operation, resource id, status; never bodies).

## MCP tools

The MCP server (`/mcp`) exposes the same data. Read credentials get 28 tools (`list_settlement_reversals`, `preview_settlement_approval` (creditor's read-only approval preview), `list_holdings`, `search_securities` (same body as `GET /currencies/securities`; pass the chosen `symbol`, `micCode`, `currency`, `name` to `update_holdings` as `code`, `exchange`, `quoteCurrency`, `name`), `get_credit_card`, the eight notification-model tools `list_notification_model_queue`, `list_notification_model_logs`, `list_notification_models`, `get_notification_model`, `list_notification_library`, `validate_notification_code`, `parse_notification_rules`, `test_notification_model`, plus `list_blocked_users`, `search_users`, `list_accounts`, `list_categories`, `search_transactions`, `get_transaction_summary`, `list_debts`, `get_report`, `get_exchange_rate`, `list_notifications` (also returns `unreadCount`), `get_transaction`, `list_currencies`, `get_profile`, `list_imported_transactions`, `list_groups`, `list_shared_expenses`); credentials with `write` also get 45 more (`request_settlement_reversal`, `approve_settlement_reversal` (destructive), `reject_settlement_reversal` (destructive), `cancel_settlement_reversal` (destructive), `approve_settlement`, `approve_settlements_batch`, `reject_settlement`, `settle_debt_directly` (creditor only; they change the counterparty's debt or ledger, are marked destructive and the assistant confirms first), `request_settlements_batch` (1 to 50 entries), `update_shared_expense`, `update_holdings` (atomic change set; unmentioned holdings untouched, `remove` deletes permanently, quantities and prices are exact decimal strings), `create_notification_model`, `update_notification_model`, `delete_notification_model`, `publish_notification_model`, `install_notification_model`, `update_notification_model_from_source`, `accept_shared_expense`, `reject_shared_expense`, `block_user`, `unblock_user`, `add_group_member`, `create_group_category`, `update_imported_transaction`, `ignore_imported_transactions`, `unignore_imported_transactions`, `import_imported_transactions` (1 to 50 ids; creates real transactions, the assistant is told to confirm with the user), `update_preferences` (name and default currency only), `mark_notifications_read` (`id` or `all: true`), `create_group`, `update_group`, `set_group_archived`, `remove_group_member`, `create_shared_expense`, `request_settlement`, `delete_settlement`, `delete_shared_expense`, `create_transaction`, `update_transaction`, `delete_transaction`, `delete_account`, `delete_category`, `create_account`, `update_account`, `set_account_archived`, `create_category`, `update_category`, `set_category_archived`). `approve_settlement`, `approve_settlements_batch`, `reject_settlement`, `settle_debt_directly`, `approve_settlement_reversal`, `reject_settlement_reversal`, `cancel_settlement_reversal`, `delete_transaction`, `delete_account`, `delete_category`, `remove_group_member`, `delete_settlement`, `delete_shared_expense`, `delete_notification_model` and `update_holdings` are marked destructive; the assistant is instructed to get explicit user confirmation first. Tools that notify or affect other users say so in their descriptions; not exposed over MCP: group delete and the `filtered` selection of imported-transaction batches. Every write call is audited as `mcp.<tool>`.

`list_notification_model_queue` and `list_notification_model_logs` are read-only tools for an owned model `id`. Queue lists `queued|processing` runs oldest first by `receivedAt`, with text truncated to 80 characters. Logs lists `completed|skipped|failed` runs newest first by `finishedAt`; text is `null` after 7-day retention. `reason` is the skip reason or error, and `transactionId` links to `get_transaction`. Both accept filters `status`, `receivedFrom`, `receivedTo`, `page`, and `pageSize` (maximum 100). `test_notification_model` previews never appear in either list.

## Grok (xAI API) with a personal API key

The xAI API calls remote MCP servers server-side and sends the token you give it as the `Authorization` header. It has no OAuth flow, so use a FlowLedger personal API key.

1. Create a key in Profile › Developer. Prefer a read-only key with an expiry.
2. Keep it in an environment variable, never in source.

```bash
export FLOWLEDGER_API_KEY=...   # fl_..., read-only
curl https://api.x.ai/v1/responses \
  -H "Authorization: Bearer $XAI_API_KEY" -H "Content-Type: application/json" \
  -d '{"model": "grok-4.7", "input": [{"role": "user", "content": "List my accounts"}],
       "tools": [{"type": "mcp", "server_url": "https://api-flowledger.razs.dev/mcp", "server_label": "flowledger",
                  "authorization": "Bearer '"$FLOWLEDGER_API_KEY"'"}]}'
```

Revoking the key in Profile › Developer stops access immediately. A read key gets the read tools only.


### Holding instruments and valuation

Investment accounts accept `crypto`, `fiat`, `stock`, `etf`, and `other`; crypto accounts accept only `crypto` (400 with a `kind` field error otherwise). Every holding returns nullable `code`, `name`, `unit`, `exchange`, `quoteCurrency` and `marketQuote` (the shared Twelve Data quote of a provider-linked stock/ETF with `price`, `currency`, `quotedAt`, `checkedAt`, `stale` and `failureReason`, else `null`), exact decimal strings for quantity and prices, and a `valuation` with source, price currency, timestamp, value and missing reason. `other` requires a name (80 characters maximum), forbids code, and permits a unit (20 characters maximum). Stock/ETF codes are tickers of up to 15 letters, digits, dots or dashes. A stock/ETF with an `exchange` is priced automatically from a stored quote unless a manual price is set; without one it requires a manual unit price. Reads never call the provider. Crypto codes have 2–10 letters/digits and cannot be fiat ISO codes; USDT is crypto.

Fiat uses cash at par. Crypto uses Binance automatically unless manually priced. Stock, ETF and other require a manual price with its currency on create; it cannot be cleared. Only crypto accepts `manualUnitPrice: null` to resume automatic pricing. Manual prices convert through the existing exchange rates. Cash and the USDT identity quote have no valuation timestamp.

`GET /accounts` returns non-null `holdingsValuation` for investment/crypto, including value zero and status `empty` without holdings; other types return null. Known values are summed exactly and rounded once. Missing prices make the known subtotal `partial`. These account types never use ledger balance in totals or net worth. The holdings aggregate has no `netDeposited` field.

Incompatible stored holdings in crypto accounts remain readable and valued; updates return 400, removal is allowed. Changing investment to crypto requires removing all non-crypto holdings; crypto to investment is allowed. Removing holdings is required before changing to a non-holding account type. `/v1` and MCP reuse these rules.

### Account contributions

Every account in `GET /accounts`, `GET /v1/accounts` and MCP `list_accounts` includes `contributions`. It is `null` except for investment and crypto accounts, where it has this shape:

```json
{"currency":"USD","incoming":"250.00","outgoing":"30.00","net":"220.00","transferCount":2,"excludedCount":0}
```

Amounts are decimal strings in the account currency, rounded to its minor units from recorded native transfer amounts without current-rate revaluation. Incoming uses `destinationAmount`; outgoing uses fee-inclusive `accountAmount`. Self-transfers, income, expenses and initial balances are excluded. Missing recorded amounts increment `excludedCount` and are omitted; `transferCount` counts included transfers, including those whose counterpart account was deleted. Edits and deletions are reflected on read. This field is informational and does not affect `holdingsValuation`, totals or net worth.
