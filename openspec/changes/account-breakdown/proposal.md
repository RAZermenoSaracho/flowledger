## Why

The owner requires for #185 release 8.2 that every balance is auditable and reconcilable (#300). An account balance could not be opened to see what it is made of.

## What Changes

- "How is this calculated?" on the balance of every account type: opening balance with its changes, money in, money out, transfers in and out, settlement records, each with its transactions.
- Investment and crypto accounts add one line per holding up to the account value.
- `GET /accounts/:id/breakdown` (web, `/v1`, MCP `get_report` type `account_balance`).

Out of scope: credit card statement periods and savings goals (rest of #300 step 5).

## Impact

- Additive API change. No database change, no stored figure, no new page. Released together with #185 8.2.
