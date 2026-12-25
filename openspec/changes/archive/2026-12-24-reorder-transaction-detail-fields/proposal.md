## Why

On the transaction Details tab, Type decides which fields appear but comes fifth, and Currency is separated from Amount by the account field (Odoo #136).

## What Changes

- Reorder the existing fields: Type, Name, Amount, Currency, amount in your currency, account, amount in account currency, destination account, amount received, fee and fee currency, card entry, refunded category, category, group, date and time, imported-from date, notes.
- No new fields, section components, validation or behaviour. Conditional fields keep their current conditions.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `transaction-form-view`: field order of the Details tab.

## Impact

`apps/web/src/pages/Transactions/components/TransactionDetailsFields.tsx` and its test. No API change.
