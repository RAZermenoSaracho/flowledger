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

`Transaction.date` is a UTC instant. The web app converts it to and from the device timezone for display and entry, and always sends a full UTC ISO instant on writes.

- **Writes:** a bare `YYYY-MM-DD` means 00:00 UTC; an offset datetime is normalized to its UTC instant. An update that omits `date` preserves the stored value.
- **Range filters:** `dateFrom` is inclusive. A datetime `dateTo` is exclusive; a bare `dateFrom`/`dateTo` covers whole UTC days. The web app sends instants for local-day boundaries (the start of the local day, and the start of the next local day for an upper bound).
- **Web date filter values:** a date filter value is `YYYY-MM-DD` (whole local days) or `YYYY-MM-DDTHH:mm` (local time to the minute), entered through one always-visible `datetime-local` field with no toggle (while empty and focused it shows a local draft of today at `00:00` for a lower bound or `23:59` for an upper bound and emits nothing until changed, so a date alone covers the whole day; a bare saved date displays at that default time). A partly filled or non-four-digit-year entry is not applied and shows "Incomplete or invalid, not applied". `filterBoundInstant` converts it to a UTC instant for a half-open `[start, end)` range: a lower bound starts at its day or minute, and an upper bound is the start of the next day or minute, so an "at most" time is inclusive of its displayed minute (2:30 PM matches stored times through 2:30:59.999 PM). This applies to list searches and to the Reports `dateFrom`/`dateTo`; chips show the value in the device locale.
- **Monthly cashflow:** buckets months in the optional IANA `timeZone` filter, defaulting to UTC. The web client sends the device timezone; API and MCP callers that omit it get UTC months.

## Currency

Every `Transaction` is denominated in `executionCurrency` (defaults to the account's currency, falling back to the user's `preferredCurrency`, falling back to `"USD"`). `resolveTransactionCurrencyFields()` in `transactions/utils/transactionCurrency.ts` looks up the live rate from `executionCurrency` to the user's `preferredCurrency` (via `currencies/services/read.service.ts`'s `getExchangeRate()`) and snapshots it as `exchangeRate`, with `amountInPreferredCurrency = amount * exchangeRate`. This snapshot is only recomputed when the transaction's `executionCurrency` or `amount` changes — it does not retroactively update if the user later changes their `preferredCurrency`.

## Account balance calculation

`calculateAccountBalance` in `transactionCalculations.ts` is the only balance function (accounts list and financial overview). It sums in exact `Prisma.Decimal` using persisted native amounts:

`initialBalance + Σ income.accountAmount − Σ (expense | transfer-out).accountAmount + Σ transfer-in.destinationAmount`

- **Native amounts:** `resolveAppliedAmounts()` in `transactions/utils/appliedAmounts.ts` sets `accountAmount`/`destinationAmount` on every write path (web, `/v1`, MCP, import, settlement). Equal currencies copy `amount`; different currencies require the stated value (400 otherwise). No rate lookup is involved, so a current rate is only ever a suggestion.
- **Valuations:** `currentBalanceInPreferredCurrency` converts the native balance at the current rate after the sum. A rate change never alters a native balance or a recorded amount.
- **Fee:** `feeAmount` is detail only. The applied amounts already include it, so it is neither subtracted again nor reported as an expense (transfers stay out of reports). The effective rate is `destinationAmount / amount` (or `accountAmount / amount`); the rate before fee is `destinationAmount / (amount − fee)` for a source-currency fee or `(destinationAmount + fee) / amount` for a destination-currency fee.
- **Account currency lock:** an account's currency cannot change once any transaction references it (400 naming `currency`).
- **Any currency is shareable:** shared-expense and settlement columns are `Decimal(38,18)`; shares and settlement amounts are exact decimal strings validated against the transaction/debt currency's minor units (`exceedsCurrencyPrecision`, 400 otherwise). All share, paid and outstanding arithmetic is `Prisma.Decimal` (precision 50, half-up, set in `db/prisma.ts`).

## Related pages

- [Categories](categories.md): personal and group categories, expense offsets.
- [Corrections and relations](corrections-and-relations.md): the correction audit and transaction relationships.
- [Imported-transaction review](imports.md): how provider transactions become transactions.
- [Shared expenses](../sharing/shared-expenses.md): sharing a transaction with participants.
