## Why

Deleting a credit card unlinks its transactions, and every income total then counted the card's payments, refunds and cashback as earned income.

## What Changes

- Deleting a card stays possible. Its income rows keep a `creditCardKind`; rows without one get the new value `other`.
- Income totals exclude unlinked income that has a kind.
- Editing such a row keeps the kind while it has no account.
- Rows unlinked earlier without a kind cannot be recognised and are not touched.

## Capabilities

### Modified Capabilities

- `credit-card-accounts`: card credits stay card credits after deletion.

## Impact

`CreditCardKind` enum gains `other` (migration, no data statement). Web delete dialog, REST, `/v1` and MCP descriptions.
