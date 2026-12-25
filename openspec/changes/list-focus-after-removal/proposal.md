## Why

When a card leaves its list after archive, delete or leave, keyboard focus falls back to the top of the page, so keyboard and screen-reader users lose their place.

## What Changes

- The shared list view moves focus to the card that took the removed one's place, else the previous card, else the list heading.
- Mouse and touch users see no change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `list-view`: a requirement for keeping the user's place when a focused row leaves the list.

## Impact

Web only: `ListView` and one new hook. No API or data change.
