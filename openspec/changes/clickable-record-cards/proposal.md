## Why

Opening a record differs from list to list (Odoo #138). Accounts, Groups, Shared expenses and Balances open from anywhere on the card; Transactions, My notification models and Awaiting-acceptance rows open only from the title; Categories open only from a menu item.

## What Changes

- `RecordCard` gains an optional `to` (plus `linkState`) or `onOpen`: the title becomes one link or button stretched over the card. Menus, inline buttons and other controls stay above it and keep working. No nested interactive elements.
- Transactions, My notification models and Awaiting-acceptance rows use `to`.
- Categories use `onOpen` to start the existing inline edit form (there is no category page and none is added).
- The redundant Edit action is removed from transaction and category menus.
- Lists that are already fully clickable are not touched. Records with no detail view (group members, API keys, connected apps, library entries) stay as they are.

## Capabilities

### New Capabilities

### Modified Capabilities

- `list-view`: record cards open their record from the whole card.
- `group-overview`: clicking a Group category card starts its edit; the menu no longer has Edit.

## Impact

`apps/web/src/components/RecordCard.tsx`, `TransactionRow.tsx`, `TransactionsPage.tsx`, `NotificationModelListItem.tsx`, `AwaitingAcceptanceTab.tsx`, `CategoryCard.tsx` and tests. Web only. Merge after #219.
