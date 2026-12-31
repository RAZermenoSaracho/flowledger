# Accounts

An `Account` is a financial account owned by one user (module `apps/api/src/modules/accounts/`). It is either manual (user-created) or linked to a provider account that was imported and confirmed by the user. Field-level detail is in the [data model](../../architecture/data-model.md#account).

## Types

`cash`, `checking`, `savings`, `credit_card`, `investment`, `crypto` and `other`.

- [Credit cards](credit-cards.md) carry a limit, a billing cycle and an interest rate.
- `investment` and `crypto` accounts hold [holdings](holdings.md); their value is their cash (the transaction-derived balance) plus the sum of known holding values.

## Currency and balances

- Every account has one native `currency` (ISO 4217 code, default `USD`). It cannot change once any transaction references the account as `accountId` or `transferToAccountId`; such a request returns 400 naming `currency`.
- The balance is `initialBalance` plus the persisted native amounts of the account's transactions, computed by one function, and is shown in the account currency. Its conversion into the user's preferred currency is a valuation at the current rate and never alters the native balance. See [Account balance calculation](../transactions/README.md#account-balance-calculation) and [Currency](../transactions/README.md#currency).
- Cross-currency writes must state the applied amount; the server never derives it from a current rate. See [Decimal-string amounts](../../api/README.md#breaking-decimal-string-amounts).

## Savings goals

An account may carry one savings goal: `goalAmount` (greater than zero, in the account currency) and an optional `goalDate`, set and cleared (`null`) through the account update. The account name is the goal name. One goal per account means the same money never backs two goals.

- Credit cards cannot have a goal (`400`), and a date needs an amount. Clearing the amount clears the date. Changing the currency clears the goal unless the same request states a new amount (the target date is then kept); changing the type to credit card clears it.
- `GET /accounts` returns `goal` with the progress: the current amount is cash plus holdings for investment and crypto accounts and the balance otherwise; `remaining` is never negative, `percent` is never below 0 (a negative balance shows 0) and may exceed 100; `requiredPerMonth` is the remaining amount over the calendar months to the date (at least one), rounded up, and is `null` without a date, once reached or after it (`overdue`, judged by the profile time zone's date).
- `partial` means holdings are missing a value; an outdated quote or rate behind a holdings value is reported once, by `holdingsValuation.outdatedAsOf`. Synced balances are only as fresh as the last sync.
- `goal` is `null` while the account is archived; the stored goal returns on restore. A goal never creates or changes transactions, balances, net worth or reports.

There are no contributions, projections, several goals per account or notifications.

## Archiving and deletion

The web app offers Archive or Restore and Delete from the three-dot menu of each account card in the list and from the account view's menu; both share the same actions, confirmation and error display. From the list you stay on the list; from the view, deleting returns to the list.

- Deleting an account is permanent: its transactions are kept but lose their account link (a transfer loses that leg), holdings and credit-card period overrides are deleted, imported-transaction links are cleared. Income on a deleted credit card stays a card credit, not income ([Credit cards](credit-cards.md#deleting-a-card)). When transactions or holdings reference it, the delete requires explicit confirmation on every surface (`?confirm=true` on REST and `/v1`, `confirm: true` on MCP `delete_account`; otherwise 409 with `transactionCount` and `holdingCount`); the web app always shows a dialog before any delete request (even for an unreferenced account), with the counts from `GET /accounts` (`transactionCount`, `holdingsValuation.holdingCount`), an "Archive instead" action and a typed account-name check. The count and delete run in one Serializable transaction.
- Archiving is a soft delete (`isArchived`, `archivedAt`): the account and its transactions are kept, archived accounts are excluded from net worth, and the account can be restored. Archive and restore are idempotent.
- Deleting an account is irreversible and has no guards: its transactions are kept but lose their account link (a transfer loses that leg's account), and imported-transaction and provider-account links are cleared. Prefer archiving.

## Provider-linked accounts

Provider accounts are imported into `ProviderAccount` rows and only become user accounts after the user confirms the link; their transactions are staged for [review](../transactions/imports.md). Provider sync, availability and the auto-sync scheduler are in [Integrations](../../integrations/README.md).

## Bank balance snapshot

Confirming a link records when we fetched the bank balance (`ProviderAccount.balanceAsOf`, the time of the sync that stored it, not the bank's own computation time; never set without one, and links made before it existed stay `null`).

- A new account starts at that balance. An existing account keeps its balance unless the user confirms replacing it (`replaceBalanceOfAccountId` on `POST /providers/accounts/confirm`, which must repeat `accountId`); that sets `initialBalance` so the balance at `balanceAsOf` equals the bank's (400 without a reported balance or with another currency), and clears the time of the account's other links. Linking without replacing leaves `balanceAsOf` `null` when the account already holds imported rows (including transfers into it from another account's import) or another of its links has a time, so what was already counted is never reinterpreted; at most one link per account has a time.
- Imported transactions the provider dates at or before the fetch count as already included, for each leg whose own account's balance was fetched by then: importing, editing or deleting them never moves that current balance. `initialBalance`, the opening balance, absorbs the difference. A transaction the bank had not counted yet but dated before the fetch is indistinguishable and is treated as included.
- Every change of `initialBalance` (replacement, manual edit, such an import, edit or deletion) is stored in `TransactionCorrection` under the account id, with before, after, reason, time and transactions, in the same database transaction as the change.
- `GET /accounts` returns `openingBalance` (`balanceAsOf`, `historyMayBeCountedTwice`, `changes`); the account page shows it. A link with no `balanceAsOf` flags the account: its imported history may be counted twice.

## Web

Accounts open in a shared Form View with type-specific sections (holdings tab, credit-card billing, net contributions). The behavior is specified in `openspec/specs/account-form-view/spec.md`.

## How a balance is calculated

"How is this calculated?" on the account page (`GET /accounts/:id/breakdown`, also `/v1` and MCP `get_report` type `account_balance`) lists the opening balance with its changes, money in, money out, transfers in and out, investment trades (only when there are any) and settlement records, each with its transactions, in the account's currency. It uses the balance's own calculation, so the lines add up to the balance; a fee is only named on its row, never subtracted again. A record with no amount applied to the account is shown as unknown, never zero, and its line and the total say how many records are not counted. An investment or crypto account then adds each holding with its quantity, price, price date, rate and value, up to the account value. A holding without a price or rate is shown as unknown, never zero. Credit card statement periods and savings goals are not covered yet.
