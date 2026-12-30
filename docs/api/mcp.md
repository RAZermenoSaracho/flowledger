# MCP server

The MCP server is mounted at `/mcp` on the API host. It accepts personal API keys (see the Grok example below) and OAuth grants (see [API keys and OAuth](../domains/identity/api-keys-and-oauth.md)). The REST surface is in [REST API v1](rest-v1.md).

## MCP tools

The MCP server (`/mcp`) exposes the same data. Read credentials get 30 tools (`list_settlement_reversals`, `preview_settlement_approval` (creditor's read-only approval preview), `list_holdings`, `search_securities` (same body as `GET /currencies/securities`; pass the chosen `symbol`, `micCode`, `currency`, `name` to `update_holdings` as `code`, `exchange`, `quoteCurrency`, `name`), `get_credit_card`, the eight notification-model tools `list_notification_model_queue`, `list_notification_model_logs`, `list_notification_models`, `get_notification_model`, `list_notification_library`, `validate_notification_code`, `parse_notification_rules`, `test_notification_model`, plus `list_blocked_users`, `search_users`, `list_accounts`, `list_categories`, `list_budgets` (this month's category budgets; `update_category` sets them with `monthlyBudget`), `search_transactions`, `get_transaction_summary`, `list_debts`, `get_report`, `get_exchange_rate`, `list_notifications` (also returns `unreadCount`), `get_transaction`, `list_currencies`, `get_profile`, `list_imported_transactions`, `list_groups`, `list_shared_expenses`); credentials with `write` also get 51 more (`request_settlement_reversal`, `approve_settlement_reversal` (destructive), `reject_settlement_reversal` (destructive), `cancel_settlement_reversal` (destructive), `approve_settlement`, `approve_settlements_batch`, `reject_settlement`, `settle_debt_directly` (creditor only; they change the counterparty's debt or ledger, are marked destructive and the assistant confirms first), `withdraw_settlement` (sender only; notifies the creditor), `request_settlements_batch` (1 to 50 entries), `update_shared_expense`, `update_holdings` (atomic change set; unmentioned holdings untouched, `remove` deletes permanently, quantities and prices are exact decimal strings), `update_credit_card_period` (closing date, due date and the bank-reported `statementAmount` of one card billing period, not the minimum payment; `null` resets; creates no transaction), `create_notification_model`, `update_notification_model`, `delete_notification_model`, `publish_notification_model`, `install_notification_model`, `update_notification_model_from_source`, `accept_shared_expense`, `reject_shared_expense`, `block_user`, `unblock_user`, `add_group_member`, `update_group_member_role` (admin only; the last admin cannot be demoted, `remove_group_member` refuses the last admin too), `create_group_category`, `update_imported_transaction`, `ignore_imported_transactions`, `unignore_imported_transactions`, `import_imported_transactions` (1 to 50 ids; creates real transactions, the assistant is told to confirm with the user), `update_preferences` (name, default currency and IANA time zone only), `mark_notifications_read` (`id` or `all: true`), `create_group`, `update_group`, `set_group_archived`, `remove_group_member`, `create_shared_expense`, `request_settlement`, `delete_settlement`, `delete_shared_expense`, `create_transaction`, `update_transaction`, `delete_transaction`, `delete_account`, `delete_category`, `create_account`, `update_account`, `set_account_archived`, `create_category`, `update_category`, `set_category_archived`). `approve_settlement`, `approve_settlements_batch`, `reject_settlement`, `withdraw_settlement`, `settle_debt_directly`, `approve_settlement_reversal`, `reject_settlement_reversal`, `cancel_settlement_reversal`, `delete_transaction`, `delete_account`, `delete_category`, `remove_group_member`, `delete_settlement`, `delete_shared_expense`, `delete_notification_model` and `update_holdings` are marked destructive; the assistant is instructed to get explicit user confirmation first. Tools that notify or affect other users say so in their descriptions. `delete_account` refuses an account that has transactions or holdings (same 409 message and counts as REST) unless called with `confirm: true`, which permanently detaches its transactions and deletes its holdings; prefer `set_account_archived`. Not exposed over MCP: group delete and the `filtered` selection of imported-transaction batches. Archived accounts, categories and groups follow the REST rule: a link equal to the stored value is accepted by `update_transaction`, `update_imported_transaction` and `update_notification_model`, a new or changed link to an archived record is an error, and `import_imported_transactions` refuses a row linked to an archived account. Every write call is audited as `mcp.<tool>`. A transaction saved without a current price has `exchangeRate` and `amountInPreferredCurrency` `null`; `create_transaction` and `update_transaction` accept `amountInPreferredCurrency` to set it by hand, and `get_transaction_summary` says `partial` when it leaves such records out.

**Tool input schemas.** `tools/list` returns each tool input as a JSON Schema object. Unknown arguments are ignored before the handler runs, so the schemas do not advertise `additionalProperties: false`; alternatives of a union appear as `oneOf`. Validation errors of a tool call use the same Zod 4 wording and datetime and integer limits as the REST API (see [the API overview](README.md)). Update tools change only the fields you send.

**Reports.** `get_report` also takes type `asset_allocation`, the same body as `GET /v1/reports/asset-allocation` (only `currency` applies), and type `recurring_expenses`, the same body as `GET /v1/reports/recurring-expenses` (`currency` and `timeZone` apply).

**Safe retries.** `create_transaction` accepts an optional `idempotencyKey`; reuse it when retrying so no duplicate is created (rules: [Create a transaction](rest-v1.md#create-a-transaction)).

**Savings goals.** `list_accounts` returns each account's `goal` progress and `update_account` sets it with `goalAmount` / `goalDate` (`null` clears), with the [REST rules](../domains/accounts/README.md#savings-goals). `list_accounts` and `list_holdings` carry the total's `outdatedAsOf` (null when current).

**Dates and time zones.** `create_transaction` and `update_transaction` accept a datetime or a bare `YYYY-MM-DD` (12:00 local on that date) plus an optional IANA `timeZone`; `search_transactions`, `get_transaction_summary` and `get_report` read bare `dateFrom`/`dateTo` as whole local days in `timeZone`. When `timeZone` is omitted the profile zone applies (`update_preferences` sets it; `get_profile` shows it), else UTC. A datetime `dateTo` is exclusive.

## Grok (xAI API) with a personal API key

The xAI API calls remote MCP servers server-side and sends the token you give it as the `Authorization` header. It has no OAuth flow, so use a FlowLedger personal API key.

1. Create a key in Profile › Security & API › Personal API keys. Prefer a read-only key with an expiry.
2. Keep it in an environment variable, never in source.

```bash
export FLOWLEDGER_API_KEY=...   # fl_..., read-only
curl https://api.x.ai/v1/responses \
  -H "Authorization: Bearer $XAI_API_KEY" -H "Content-Type: application/json" \
  -d '{"model": "grok-4.7", "input": [{"role": "user", "content": "List my accounts"}],
       "tools": [{"type": "mcp", "server_url": "https://<api-host>/mcp", "server_label": "flowledger",
                  "authorization": "Bearer '"$FLOWLEDGER_API_KEY"'"}]}'
```

Revoking the key in Profile › Security & API › Personal API keys stops access immediately. A read key gets the read tools only.

## Notification-model tools

The MCP server exposes the REST model functionality, calling the same services (no second rule engine; scripts still run only in the sandbox).

- Read: `list_notification_model_queue`, `list_notification_model_logs`, `list_notification_models`, `get_notification_model`, `list_notification_library` (optional `modelId`), `validate_notification_code`, `parse_notification_rules`, `test_notification_model`.
- Write (`write` scope; audited as `mcp.<tool>`): `create_notification_model`, `update_notification_model`, `delete_notification_model`, `publish_notification_model`, `install_notification_model`, `update_notification_model_from_source`.

`list_notification_model_queue` and `list_notification_model_logs` are read-only tools for an owned model `id`. Queue lists `queued|processing` runs oldest first by `receivedAt`, with text truncated to 80 characters. Logs lists `completed|skipped|failed` runs newest first by `finishedAt`; text is `null` after 7-day retention. `reason` is the skip reason or error, and `transactionId` links to `get_transaction`. Both accept filters `status`, `receivedFrom`, `receivedTo`, `page`, and `pageSize` (maximum 100). `test_notification_model` previews never appear in either list.

- `test_notification_model` is a dry run: it persists no run and creates no transaction. Real ingestion is only via the model's ingest endpoint, which is not an MCP tool.
- `create`/`update` accept either `code` or visual `rules` (mutually exclusive). `rules` are converted with `generateNotificationCode`, the same call the web Form editor uses, so the saved code is byte-identical.
- `create`/`update` also accept `notifyOnSuccess`, `notifyOnFailure` and `notifyOnSkip` (see [outcome notifications](../domains/notifications/notification-models.md#outcome-notifications)).
- An installed copy starts with empty bindings; set them with `update_notification_model` using ids from `list_accounts` / `list_categories` / `list_groups`. `visibility: "private"` unpublishes.
