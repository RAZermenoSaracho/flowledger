## Why

Deleting an account only unlinked its rows. A foreign charge then lost the currency of its applied amount and was converted again at today's rate (a 1,700 MXN charge showed 200), and payments into a deleted card left the card credits.

## What Changes

- New optional column `Transaction.deletedAccountCurrency`, written in the same database transaction that deletes the account.
- Reports read it through the existing `chargedAmount` rule; no new conversion rule.
- Card income and transfers into a deleted card stay in `creditCardCredits`.
- Editing income or expense of a deleted account without giving it an account keeps its stored applied amount (before, such an edit was refused with a 400).
- No backfill: accounts deleted earlier stay unknown and reports say so (`deleted_account_currency_unknown`).

## Capabilities

### Modified Capabilities

- `multi-currency-balances`: applied amounts survive account deletion.

## Impact

Additive nullable column; `DELETE /accounts/:id`, the report responses and the financial overview on web, `/v1` and MCP.
