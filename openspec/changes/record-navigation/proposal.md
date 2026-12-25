## Why

Reviewing several records means returning to the list each time, and the list has by then lost its filters, sorting and page (Odoo #134, approved with Odoo-style previous/next).

## What Changes

- The shared `FormView` header shows previous / "position of total" / next when a record was opened from a list.
- Navigation follows that list's order, filters, search, sorting and grouping, crossing page boundaries through the existing list endpoints and wrapping from the last record to the first and back. The buttons look like the options menu trigger.
- Returning to the list (back arrow or browser Back) restores its search, sorting, grouping and page.
- Unsaved edits ask for confirmation with the existing dialog.
- Version 1 covers Transactions (main list and the account/group Transactions tabs), Accounts, Groups, Shared expenses, person Balances and My notification models. Categories have no detail view.
- No backend, API or schema change. No new global store.

## Capabilities

### New Capabilities

- `record-navigation`: previous/next navigation between records of the originating list, and restoring that list.

### Modified Capabilities

## Impact

`apps/web` only: `components/FormView/`, a new `hooks/useRecordPager.ts` and `hooks/useListView.ts`, `usePagination`, `SearchBar` (initial group-by), `RecordCard` link state, and the lists and detail pages above. Depends on #138 and #272. Merge after #139 (same `SearchBar` file). Does not depend on #183.
