# Public API

A small, key-authenticated HTTP surface over your own personal-finance data. Everything not listed here returns `404` (deny by default). `DELETE` exists for transactions, accounts and categories and behaves exactly like the web app's delete (see the table); prefer archiving.

## Authentication

Create a personal API key in the web app (Profile › Security & API › Personal API keys). Send it on every request:

```
Authorization: Bearer fl_...
```

Only API keys are accepted. Web-session tokens, revoked, expired or unknown keys get `401`.

| Scope | Allows |
|---|---|
| `read` | all `GET` routes |
| `write` | `POST`, `PUT` and `DELETE` (also satisfies `read`) |

A key lacking the scope gets `403` (checked before body validation).

## Querying and pagination

List and summary routes take a `query` parameter holding a JSON-encoded expression:

```bash
curl -G "$PUBLIC_API_URL/v1/transactions" \
  -H "Authorization: Bearer $FL_KEY" \
  --data-urlencode 'query={"where":{"field":"type","op":"=","value":"expense"},"pagination":{"kind":"offset","page":2,"pageSize":25}}'
```

`GET /v1/transactions` returns at most 100 rows: with no pagination it returns page 1 of 50; a `pageSize` above 100 is reduced to 100; `pageSize < 1`, non-`offset` pagination or malformed JSON return `400`. `meta` reports the total and page count. On the internal `GET /transactions`, a request with no pagination returns at most 10,000 rows and `meta.truncated` is `true` when more matched (otherwise `false`).

### Accepted fields

`where` and `sort` accept only the field paths below, written exactly as listed. Any other path returns `400` (`Field <path> can't be queried`).

| List | Fields |
|---|---|
| Transactions and their summary | `id`, `userId`, `name`, `notes`, `amount`, `accountAmount`, `destinationAmount`, `feeAmount`, `feeCurrency`, `executionCurrency`, `exchangeRate`, `amountInPreferredCurrency`, `isSettlement`, `valueCurrency`, `type`, `date`, `categoryId`, `expenseOffsetCategoryId`, `groupId`, `accountId`, `transferToAccountId`, `creditCardKind`, `fromDeletedCard`, `createdAt`, `updatedAt`, `account.type`; in `where` only: `classification`, `transactionFilterType` |
| Imported transactions | `id`, `userId`, `status`, `provider`, `providerUserId`, `providerCredentialId`, `providerAccountId`, `providerTransactionId`, `providerAccountRefId`, `providerAccount.accountId`, `connectionId`, `transactionId`, `categoryId`, `description`, `amount`, `currency`, `transactionDate`, `refreshDate`, `errorMessage`, `createdAt`, `updatedAt`; in `where` only: `search` |
| Accounts | `id`, `userId`, `name`, `identifier`, `currency`, `initialBalance`, `type`, `creditLimit`, `statementClosingDay`, `paymentDueRule`, `paymentDueValue`, `billingTimeZone`, `annualInterestRate`, `goalAmount`, `goalDate`, `isArchived`, `archivedAt`, `createdAt`, `updatedAt`; in `where` only: `source` |
| Categories | `id`, `groupId`, `name`, `type`, `color`, `isArchived`, `archivedAt`, `createdAt`, `updatedAt` |
| Groups | `id`, `name`, `description`, `ownerUserId`, `isArchived`, `archivedAt`, `createdAt`, `updatedAt` |
| Shared expenses | `id`, `title`, `totalAmount`, `status`, `createdAt`, `updatedAt` |
| Notification models | `id`, `userId`, `name`, `description`, `code`, `isActive`, `visibility`, `sourceVersionId`, `notifyOnSuccess`, `notifyOnFailure`, `notifyOnSkip`, `createdAt`, `updatedAt` |
| Notification model queue and logs | `id`, `modelId`, `userId`, `status`, `text`, `reason`, `transactionId`, `receivedAt`, `startedAt`, `finishedAt` |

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

Errors are JSON: `{ "message": "...", "issues"?: ... }` with status `400`, `401`, `403`, `404`, `413`, `415`, `429` or `500`. A malformed JSON body returns `400` (`Invalid request body`), an oversized body (over 1 MB) `413`, and an unsupported content encoding or charset `415`. Validation failures use `message: "Validation failed"` with `issues: { formErrors: string[], fieldErrors: { [field]: string[] } }`. The built-in texts are the Zod 4 wording, for example `Invalid input: expected string, received undefined`, `Too small: expected string to have >=8 characters` and `Invalid email address`; clients should match on the field key and not on the text. Datetimes must carry seconds and either `Z` or a colon offset (`2026-12-19T10:00:00+02:00`; `+0200` and `T10:00Z` are rejected), and integers above 2^53 (such as `page` or `offset`) are rejected. Error bodies never echo your key.

All `/v1` traffic (including unauthenticated) shares a rate limiter, keyed by key hash or IP: 120 requests per minute. Exceeding it returns `429`; see the `RateLimit-*` response headers.

Every `POST`/`PUT`/`DELETE` is written to the server audit log (user, key id, operation, resource id, status; never bodies).

## Reference

- [REST API v1](rest-v1.md): endpoint tables, creating a transaction, holding instruments and account contributions.
- [MCP server](mcp.md): tools for personal data, groups and notification models, and the Grok example.
- OAuth connection for ChatGPT, Claude Code and other MCP clients: [API keys and OAuth](../domains/identity/api-keys-and-oauth.md).
