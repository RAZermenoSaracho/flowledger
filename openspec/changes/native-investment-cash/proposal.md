## Why

Odoo #185, release 8.2. An investment or crypto account ignores its own transactions: moving money from a bank into it lowers net worth until a cash holding is retyped by hand. The owner decided that cash is the native behavior of these accounts, with no switch, mode or start date.

## What Changes

- **Cash = the account balance**, computed by the same function as a bank account (opening balance plus recorded transactions).
- **Account value = cash + holdings**, in the one valuation function every surface already uses.
- A cash holding in the account's own currency no longer exists; the API refuses one. Cash in other currencies stays a holding.
- The opening balance is shown and editable on these accounts, with the existing history.
- One-time data migration: each account's opening balance becomes the cash it shows today, and that cash holding is removed. No schema change.
- The `investment_without_holdings` disclosure is retired.

Out of scope: releases 8.3 to 8.8.

## Owner decisions

Approved: cash is mandatory for every investment and crypto account, computed like a bank balance from the existing opening balance; no mode, activation date, new column, parallel ledger or artificial transactions; account-currency cash is never also a holding, while other currencies and stablecoins stay holdings; future Buys reject insufficient cash from the trade date onwards; release 8.1 goes out unchanged before 8.2. For the existing accounts, the two ignored opening balances become 0, the previous values are kept in account history, and the owner enters the actual cash after deployment.

**Approved, 2026-12-30:** the exact migration statement and rollback in `design.md`; they were rehearsed on a private copy of a production backup and go to staging and then production only through the signed release.

## Capabilities

### Modified Capabilities

- `account-holdings`: holding kinds, account value.
- `account-form-view`: header and holdings tab; initial balance shown.
- `financial-overview`: account values and disclosures.
- `asset-allocation-report`: cash counted as Cash.

## Impact

`database/` (data migration only); API holdings valuation, holdings and account update, financial overview, asset allocation, account read (goals); shared types; web account form and page; MCP descriptions; `docs/domains/accounts/holdings.md`, `docs/domains/reporting/`, `docs/api/`. Depends on 8.1 and `bank-balance-snapshot`.

## Staging Acceptance

1. Every investment and crypto account shows the same total as before deploy, and net worth is unchanged.
2. An account that had 1,000 of cash shows cash 1,000, opening balance 1,000 and no cash row among its holdings.
3. Transfer 300 in from a bank: cash 1,300, account value up 300, net worth unchanged.
4. Delete the transfer: cash 1,000.
5. Adding cash in the account currency as a holding is refused; another currency is accepted.
6. An account with no holdings and a 500 opening balance shows 500 and counts 500 in net worth.
7. At 320 px nothing scrolls horizontally.
