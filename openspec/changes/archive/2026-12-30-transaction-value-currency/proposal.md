## Why

A transaction stores its value in the preferred currency but not which currency that was. After a preference change the value is relabelled with the new currency, an amount edit applies the old rate to it, and totals add amounts of different currencies.

## What Changes

- Store the currency of the value (`valueCurrency`, nullable, additive migration, no backfill). Existing values are kept and read as "unknown currency".
- Label the value with its stored currency; define what an amount edit and a hand-entered value do.
- Summary, filter and sort by value convert into the preferred currency and say when a total is estimated or incomplete.

## Capabilities

### New Capabilities

- `transaction-value-currency`: the currency of a transaction's stored value and how readers use it.

## Impact

Transactions API, `/v1`, MCP (`valueCurrency`, summary `currency` and `estimated`), the transaction detail field, one migration.
