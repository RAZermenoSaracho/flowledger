## Why

Release 8.3 of #185. Release 8.4 will write investment trades. Once such rows exist, rolling 8.4 back is only safe if the release before it reads them correctly.

## What Changes

- Four stored transaction types: `buy`, `sell`, `swap`, `asset_transfer` (additive enum migration, no data change).
- Every reader handles them: they move cash through the existing account balance and are never income or expense.
- Creating, editing, deleting or sharing one is refused on web, `/v1` and MCP. The web shows them read-only.

## Capabilities

### New Capabilities

- `investment-trades`: how stored trades are read, and that nothing writes them yet.

## Impact

Shared types and schemas, Prisma enum, balance, breakdown, card billing, classification, totals, sharing, account deletion, transaction list and detail pages. Stacked on #335.
