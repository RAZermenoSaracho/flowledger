## Why

Two gaps in the existing search (Odoo #139, reframed by the owner to refinements only): the filter editor does not close with Escape and never takes focus, and on narrow screens a long active-filter chip does not fit its single scrolling row, hiding its text and remove button.

## What Changes

- The filter editor uses the existing `ModalDialog` (native `<dialog>`): Escape closes it without applying, focus moves into it, and focus returns to the search controls afterwards.
- At every width the search bar keeps its single-row height: chips and the input scroll sideways inside it, the search icon and menu button stay fixed, and long chips truncate. Below `sm`, a chip is capped to part of the row and has a larger remove target. This supersedes the earlier wrapping behaviour.
- Not included: field auto-discovery, relation filtering, saved filters, new operators or any API change.

## Capabilities

### New Capabilities

### Modified Capabilities

- `search-filter-chips`: Escape on the filter editor and chip layout on narrow screens.

## Impact

`apps/web/src/components/SearchBar/{FilterBuilder,SearchBar}.tsx`, possibly `ModalDialog.tsx` (backdrop close), their tests and a responsive scenario. Applies to every list using `SearchBar`. Web only.
