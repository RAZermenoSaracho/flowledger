# Transactions

| Type | Accounts | Category |
|---|---|---|
| `income` | `accountId` optional | Required (unless group transaction) |
| `expense` | `accountId` optional | Required (unless group transaction) |
| `transfer` | Both `accountId` AND `transferToAccountId` required | None allowed |

Transfers: cannot have categories, groups, or shared expenses. Source and destination accounts must differ.

Archived accounts: a transaction keeps its link to an archived account, and an update whose `accountId` / `transferToAccountId` equals the stored value is accepted on web, REST, `/v1` and MCP (an archived link is not re-validated). Creating a transaction on, or changing a link to, an archived account is rejected with 400. The web account selectors omit archived accounts except the transaction's currently selected one, labelled "(archived)"; restoring an account makes it selectable again.

Archived categories follow the same rule: an update whose `categoryId` or `expenseOffsetCategoryId` equals the stored value (personal, group, or a group that has since been archived) is accepted on web, REST, `/v1` and MCP, while a new or changed link to an archived category is rejected with 400. On the personal path an unchanged category is not re-validated at all (the stored link was validated when it was set); the group path still enforces membership and access. A new or changed category is ownership-checked as before, and another user's category is rejected exactly as before.

## Date and time

`Transaction.date` is one canonical UTC instant (minute precision from the web) for every transaction; there is no date-only column, flag or second date model.

- **Effective time zone:** every local-to-UTC conversion on the server uses one zone: the request's `timeZone` (an IANA name, accepted on transaction writes, report and search filters on the web API, `/v1` and MCP), else the user's profile `User.timeZone`, else UTC. The profile zone is nullable. The web initializes it from the browser once through `PUT /users/me/default-time-zone`, which the server applies only while the stored zone is null (an existing zone is returned unchanged), so a stale client can never overwrite it; it is editable in Profile > General (also `PATCH /v1/me` and MCP `update_preferences`). The web uses the profile zone when set and the browser zone otherwise for entry, display, filters and month grouping, and sends it explicitly. Changing the zone never changes a stored instant.
- **Writes:** an offset datetime is normalized to its UTC instant. A bare `YYYY-MM-DD` becomes **12:00 local on that date in the effective zone** (for example `2026-11-05` is `2026-11-05T18:00:00.000Z` at `America/Mexico_City` and `2026-11-04T23:00:00.000Z` at `Pacific/Tongatapu`). That noon is an input convention, not a claim about execution time; send a datetime when the time matters. The response returns the stored instant. Notification-model dates follow the same rule through the profile zone. An update that omits `date` preserves the stored value. New web transactions default to the current local date and time, and entering a time is never required.
- **Range filters:** `dateFrom` is inclusive and a datetime `dateTo` is exclusive. A bare `dateFrom`/`dateTo` is a whole **local day in the effective zone**, converted to UTC (`dateTo` becomes the next local day's start as an exclusive bound). This applies to reports and month buckets, monthly summaries, `/v1` and MCP search and summary, the raw `date` conditions of the transactions list (`>=`, `>`, `<`, `<=`, `=`, `!=` with a bare date), and the imported-transaction `YYYY-MM-DD` search. A DST gap resolves forward by the gap length and an overlap to the earlier instant, so a local day is 23, 24 or 25 hours. Credit-card cycles keep the card's own `billingTimeZone`.
- **Web date filter values:** a date filter value is `YYYY-MM-DD` (whole local days) or `YYYY-MM-DDTHH:mm` (local time to the minute), entered through one always-visible `datetime-local` field with no toggle (while empty and focused it shows a local draft of today at `00:00` for a lower bound or `23:59` for an upper bound and emits nothing until changed, so a date alone covers the whole day; a bare saved date displays at that default time). A partly filled or non-four-digit-year entry is not applied and shows "Incomplete or invalid, not applied". `filterBoundInstant` converts it to a UTC instant for a half-open `[start, end)` range: a lower bound starts at its day or minute, and an upper bound is the start of the next day or minute, so an "at most" time is inclusive of its displayed minute (2:30 PM matches stored times through 2:30:59.999 PM). This applies to list searches and to the Reports `dateFrom`/`dateTo`; chips show the value in the device locale.
- **Monthly cashflow:** buckets months in the effective zone (`timeZone` filter, else the profile zone, else UTC). The web client sends its active zone.
- **Display:** the web shows date and time in the active zone for every transaction, with a subtle zone label (for example `GMT-6`) beside the displayed date and under the date-time input.
- **Provider dates:** `ProviderImportedTransaction.transactionDate` keeps the provider's value. When a row becomes a transaction, the provider adapter may map a date-only payload to 12:00 local in the importing user's profile zone (UTC when unset); see [Syncfy](../../integrations/syncfy.md#transaction-dates).
- **Existing rows and limitations:** rows written before this behavior are not migrated or rewritten and are read as the instants they hold. Bare-date writes used to store `00:00:00Z` (shown the previous evening at negative offsets) and Syncfy rows hold `12:00:00Z` (shown mid-morning at UTC-6); the web no longer hides the time for linked imports. A viewer in a zone 12 or more hours from the writer's can see an adjacent day for any instant. Changing the profile zone moves which local day or month an instant falls in, so a closed month can shift for a user who changes zone.

## Currency

Every `Transaction` is denominated in `executionCurrency` (defaults to the account's currency, falling back to the user's `preferredCurrency`, falling back to `"USD"`). `resolveTransactionCurrencyFields()` in `transactions/utils/transactionCurrency.ts` looks up the current rate from `executionCurrency` to the user's `preferredCurrency` and snapshots it as `exchangeRate`, with `amountInPreferredCurrency = amount * exchangeRate`. This snapshot is only recomputed when the transaction's `executionCurrency` or `amount` changes — it does not retroactively update if the user later changes their `preferredCurrency`.

`valueCurrency` names the currency of that value and is set on every save that writes it; the web labels the field with it, not with the current preference. A value without `valueCurrency` (saved before the column existed) has an **unknown currency**: it is kept as stored, shown as unknown and never assumed to be in the preferred currency.

- **Amount-only edit:** the value stays in its own currency, scaled by its own rate (an unknown currency stays unknown). When the preferred currency is the transaction's own, the value becomes the new amount. A rate of another currency is never applied. This holds for automatic and hand-entered values alike.
- **Hand-entered value:** in the preferred currency unless the request names `valueCurrency`; the web always sends the currency its field names. Sending the stored number back without `valueCurrency` does not restate it: its currency, or lack of one, is kept.
- An unknown-currency value keeps its own precision (at least two decimals) on an amount edit.
- **Totals, filters and sort** by value are in the preferred currency (USD without one): each stored currency is converted at the current rate, and a value of unknown currency is replaced by the original amount. The summary sums per currency, converts once returns `estimated: true` when it had to convert, `partial` when a currency has no rate, and `stale_prices` with `pricesAsOf` when a rate is outdated.

A transaction can always be saved. Without a current price (missing, or a crypto price that is outdated) both fields are `null`: never zero, never an old rate. Nothing fills them later, because a later rate is not the rate of that transaction; an amount edit keeps them empty and a currency change looks the price up again. The user can set `amountInPreferredCurrency` by hand (web, `/v1`, MCP), and the rate is derived from it: it has the sign of `amount`, and can be corrected later. A changed value is recorded in the correction history. Sorting by value puts empty values last. An unknown currency code sent through the API is saved with an empty value too, because it cannot be told apart from a coin that is no longer traded. The transactions summary leaves empty values out and says so (`partial`, `excluded`, `disclosures`). Numeric filters do not match an empty value. Period reports are unaffected: they convert `amount` at the current rate.

## Account balance calculation

`calculateAccountBalance` in `transactionCalculations.ts` is the only balance function (accounts list and financial overview). It sums in exact `Prisma.Decimal` using persisted native amounts:

`initialBalance + Σ (income | sell).accountAmount − Σ (expense | transfer-out | buy | swap | asset_transfer).accountAmount + Σ transfer-in.destinationAmount`

- **Native amounts:** `resolveAppliedAmounts()` in `transactions/utils/appliedAmounts.ts` sets `accountAmount`/`destinationAmount` on every write path (web, `/v1`, MCP, import, settlement). Equal currencies copy `amount`; different currencies require the stated value (400 otherwise). No rate lookup is involved, so a current rate is only ever a suggestion.
- **Valuations:** `currentBalanceInPreferredCurrency` converts the native balance at the current rate after the sum. A rate change never alters a native balance or a recorded amount.
- **Fee:** `feeAmount` is detail only. The applied amounts already include it, so it is neither subtracted again nor reported as an expense (transfers stay out of reports). The effective rate is `destinationAmount / amount` (or `accountAmount / amount`); the rate before fee is `destinationAmount / (amount − fee)` for a source-currency fee or `(destinationAmount + fee) / amount` for a destination-currency fee.
- **Account currency lock:** an account's currency cannot change once any transaction references it (400 naming `currency`).
- **Any currency is shareable:** shared-expense and settlement columns are `Decimal(38,18)`; shares and settlement amounts are exact decimal strings validated against the transaction/debt currency's minor units (`exceedsCurrencyPrecision`, 400 otherwise). All share, paid and outstanding arithmetic is `Prisma.Decimal` (precision 50, half-up, set in `db/prisma.ts`).

## Investment trades

`buy`, `sell`, `swap` and `asset_transfer` are stored types the app reads and shows but cannot yet write: create, update, delete and share answer `400` on web, `/v1` and MCP. `accountAmount` is the cash a trade moved on `accountId`, fees included (`null` for a swap or asset transfer with no cash fee); `destinationAmount` is unused. A trade is not income or expense, takes no category or group, is never shared, and appears on its own line of the [balance breakdown](../accounts/README.md). The web shows it read-only.

## Related pages

- [Categories](categories.md): personal and group categories, expense offsets.
- [Corrections and relations](corrections-and-relations.md): the correction audit and transaction relationships.
- [Imported-transaction review](imports.md): how provider transactions become transactions.
- [Shared expenses](../sharing/shared-expenses.md): sharing a transaction with participants.

## Checking totals

The Transactions page shows the totals of every record its filters match, not only the page shown: income and expenses apart, per currency the records happened in, and their converted total in the preferred currency when those differ (labelled estimated or partial). Transfers, settlements and card credits are not counted.

A link opens the page with filters applied: `/transactions?filters=` followed by URL-encoded JSON, a list of `[field, operator, value]` conditions that all apply, where `{"any": [...]}` holds alternatives (`apps/web/src/pages/Transactions/utils/transactionLink.ts`). Only conditions the filter panel offers are applied; others are ignored. The API scopes every query to the signed-in user, so another user's id matches nothing. A search changed on the page is kept in its history entry and wins over the link.

Reports keeps its filters, amount mode, currency, open "How is this calculated?" panels and scroll position when you return to it with Back.

