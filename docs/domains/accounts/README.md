# Accounts

An `Account` is a financial account owned by one user (module `apps/api/src/modules/accounts/`). It is either manual (user-created) or linked to a provider account that was imported and confirmed by the user. Field-level detail is in the [data model](../../architecture/data-model.md#account).

## Types

`cash`, `checking`, `savings`, `credit_card`, `investment`, `crypto` and `other`.

- [Credit cards](credit-cards.md) carry a limit, a billing cycle and an interest rate.
- `investment` and `crypto` accounts hold [holdings](holdings.md); their value is the sum of known holding values and their transaction-derived balance never counts toward net worth.

## Currency and balances

- Every account has one native `currency` (ISO 4217 code, default `USD`). It cannot change once any transaction references the account as `accountId` or `transferToAccountId`; such a request returns 400 naming `currency`.
- The balance is `initialBalance` plus the persisted native amounts of the account's transactions, computed by one function, and is shown in the account currency. Its conversion into the user's preferred currency is a valuation at the current rate and never alters the native balance. See [Account balance calculation](../transactions/README.md#account-balance-calculation) and [Currency](../transactions/README.md#currency).
- Cross-currency writes must state the applied amount; the server never derives it from a current rate. See [Decimal-string amounts](../../api/README.md#breaking-decimal-string-amounts).

## Archiving and deletion

The web app offers Archive or Restore and Delete from the three-dot menu of each account card in the list and from the account view's menu; both share the same actions, confirmation and error display. From the list you stay on the list; from the view, deleting returns to the list.

- Deleting an account is permanent: its transactions are kept but lose their account link (a transfer loses that leg), holdings and credit-card period overrides are deleted, imported-transaction links are cleared. When transactions or holdings reference it, the delete requires explicit confirmation on every surface (`?confirm=true` on REST and `/v1`, `confirm: true` on MCP `delete_account`; otherwise 409 with `transactionCount` and `holdingCount`); the web app always shows a dialog before any delete request (even for an unreferenced account), with the counts from `GET /accounts` (`transactionCount`, `holdingsValuation.holdingCount`), an "Archive instead" action and a typed account-name check. The count and delete run in one Serializable transaction.
- Archiving is a soft delete (`isArchived`, `archivedAt`): the account and its transactions are kept, archived accounts are excluded from net worth, and the account can be restored. Archive and restore are idempotent.
- Deleting an account is irreversible and has no guards: its transactions are kept but lose their account link (a transfer loses that leg's account), and imported-transaction and provider-account links are cleared. Prefer archiving.

## Provider-linked accounts

Provider accounts are imported into `ProviderAccount` rows and only become user accounts after the user confirms the link; their transactions are staged for [review](../transactions/imports.md). Provider sync, availability and the auto-sync scheduler are in [Integrations](../../integrations/README.md).

## Web

Accounts open in a shared Form View with type-specific sections (holdings tab, credit-card billing, net contributions). The behavior is specified in `openspec/specs/account-form-view/spec.md`.
