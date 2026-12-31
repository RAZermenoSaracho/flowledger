## Why

Deleting a credit card unlinks its transactions, and every income total then counted the card's payments, refunds and cashback as earned income.

## What Changes

- Deleting a card stays possible. Its income rows are marked `fromDeletedCard`; settlement rows keep their `updatedAt`.
- Income totals exclude unlinked income that has the mark or a kind.
- Editing such a row keeps the kind while it has no account.
- Rows unlinked earlier without a kind cannot be recognised and are not touched.

## Capabilities

### Modified Capabilities

- `credit-card-accounts`: card credits stay card credits after deletion.

## Impact

One additive column `Transaction.fromDeletedCard` (default false, no data statement). A new `creditCardKind` value was rejected: the previous Prisma client cannot read an unknown enum value, so a rollback would break reads. The column needs no rollback step: previous code ignores it (and counts those rows as income again, as before this change). Web delete dialog, REST, `/v1` and MCP descriptions.
