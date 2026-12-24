## Why

Category cards show standalone Archive and Delete buttons when they are wide enough, unlike the other record cards (Odoo #282).

## What Changes

- Personal and group category cards always offer their actions from the three-dot menu, on every screen size.
- Actions, handlers, permissions, confirmation dialogs, error handling and in-place editing are unchanged.

## Capabilities

### New Capabilities

### Modified Capabilities

- `list-view`: category card actions live in the card menu.

## Impact

`apps/web/src/pages/Categories/components/CategoryCard.tsx` and tests. Web only.
