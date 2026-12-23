## Why

Two gaps in the existing search (Odoo #139, reframed by the owner to refinements only): the filter editor does not close with Escape and never takes focus, and on narrow screens a long active-filter chip does not fit its single scrolling row, hiding its text and remove button.

## What Changes

- The filter editor uses the existing `ModalDialog` (native `<dialog>`): Escape closes it without applying, focus moves into it, and focus returns to the search controls afterwards.
- Below the `sm` breakpoint, chips wrap and each chip truncates within the row. From `sm` up nothing changes.
- Not included: field auto-discovery, relation filtering, saved filters, new operators or any API change.

## Capabilities

### New Capabilities

### Modified Capabilities

- `search-filter-chips`: Escape on the filter editor and chip layout on narrow screens.

## Impact

`apps/web/src/components/SearchBar/{FilterBuilder,SearchBar}.tsx`, possibly `ModalDialog.tsx` (backdrop close), their tests and a responsive scenario. Applies to every list using `SearchBar`. Web only.
