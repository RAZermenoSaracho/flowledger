## Why

Odoo #185, release 8.2 of the approved plan. Moving money from a bank into an investment or crypto account does not raise its cash, so net worth drops until the cash holding is retyped by hand.

## What Changes

- Optional, per `investment` or `crypto` account: **track cash from a start date**. One new column, `Account.cashTrackingFrom`, `null` by default.
- While on, the account's cash holding in the account currency shows **opening cash + the effect of the account's recorded transactions dated from the start**. Deposits, withdrawals and transfers (and income, expenses and settlement payments on the account) move it.
- The figure is computed when read. Transactions never write holdings; there is no cash ledger and no generated transaction.
- The opening cash and every change of the setting are kept in the existing opening-balance history, with before and after.
- Accounts without tracking behave exactly as today. Nothing is backfilled.

Out of scope: releases 8.3 to 8.8 (new transaction types, Buy, Sell, Asset Transfer, Swap, performance).

## Owner decisions still open

The approved plan does not settle these. The specs are written with the recommendation (A).

| Point | A (recommended) | B |
|---|---|---|
| Switching tracking off | keep the cash shown now; no figure changes | return to the opening amount |
| Changing the start date | keep the opening amount, show the new cash before saving | keep the cash shown now and re-derive the opening |
| Cash below zero (a back-dated or large withdrawal) | allow and say so; trades (8.4) will refuse to overspend | refuse the write, imports included |
| Which accounts | `investment` and `crypto` | `investment` only |
| Turning on without a cash holding in the account currency | refuse, "add your cash first" | create one at 0 |

## Capabilities

### Modified Capabilities

- `account-holdings`: cash tracking, what the cash figure is made of, protection of the tracked cash holding.
- `account-form-view`: the setting, the cash breakdown, the warning.

## Impact

`database/` (one optional column); `packages/shared` (account update schema, account and holding types); API holdings valuation, account update and holdings update; web account page; MCP descriptions; `docs/domains/accounts/holdings.md`, `docs/architecture/data-model.md`, `docs/api/rest-v1.md`, `docs/api/mcp.md`. Depends on 8.1 and `bank-balance-snapshot`.

## Staging Acceptance

1. An untracked account and net worth show the same figures as before deploy.
2. With 1,000 USD cash, turn tracking on from today, transfer 300 in from a bank: cash 1,300, net worth unchanged.
3. Delete the transfer: cash 1,000.
4. Type 1,250 as the cash: it shows 1,250, and the history lists the change.
5. Turn tracking off: cash stays 1,250 and a new transfer no longer moves it.
6. At phone width the new controls and breakdown have no horizontal scroll.
