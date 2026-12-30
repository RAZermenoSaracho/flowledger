## Why

Linking a bank set the account to the bank's balance, and importing the history behind that balance counted it again.

## What Changes

- New optional column `ProviderAccount.balanceAsOf`: when the bank balance was read. Never fabricated; existing links stay `null`.
- Imported transactions dated at or before it do not move the current balance; the opening balance absorbs them.
- Linking an existing account replaces its balance only with `replaceBalance: true` (web checkbox).
- Account reads expose `openingBalance` with every change, before and after.

## Capabilities

### Modified Capabilities

- `multi-currency-balances`: balances rest on a dated bank snapshot.

## Impact

One additive column; accounts list on web, REST, `/v1` and MCP; provider confirm request.
