## Why

A foreign-currency purchase or card payment was revalued at today's rate in reports although the exact amount charged to the account is stored, so reports and the account or card page disagreed.

## What Changes

- When the report currency is the account's currency, report figures use the stored applied amount. Every account type follows the same rule.
- Otherwise the original amount is converted at the current rate, as before. Stored amounts and currencies do not change.

## Capabilities

### Modified Capabilities

- `multi-currency-balances`: reports count the applied account amount in the account's currency.

## Impact

Summary, category, cashflow, card credits, budgets, savings rate and group summary figures on REST, `/v1` and MCP. No schema change.
