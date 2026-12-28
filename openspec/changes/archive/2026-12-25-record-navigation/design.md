## Context

- List search, sort, grouping and offset live in component state (`TransactionsPage`, `SearchBar`, `usePagination`) and are lost on leaving.
- Only Transactions, Imported transactions, Related transactions and notification model lists are paginated (`{kind:"range",offset,limit}`, stable `id` tiebreak). Accounts, Groups, Shared expenses and Balances arrive whole.
- Detail routes reuse one component instance across ids. `useFormDraft` keeps edited keys when `initial` changes, so switching between two cached records could carry edits from one onto the other.
- `FormView`'s tab switch calls `setSearchParams` without `state`, which drops `location.state` (already loses the back target today).

## Options

1. **Snapshot of ids in router history state, plus adjacent-window fetch from the existing list endpoint (chosen).** No backend work; only ids are stored; order, filters and permissions stay server-side.
2. Backend neighbours endpoint. Needs window queries over user-chosen sorts (raw SQL needs owner approval) or reading every matching id, plus one endpoint per model and `/v1`/MCP parity questions. Rejected.
3. List query in the URL, neighbours recomputed by the detail page. Gives shareable links but needs filter-tree serialization and long URLs. Rejected.

## Decisions

- History state on the detail entry: `{ from, pager: { ids, offset, total, query? }, list }`. `ids` are in displayed order (flattened groups). `query` (where, sort, group-by, limit) exists only for paginated sources. `list` is what restores the originating list.
- `FormView` takes `recordPager={{ path, fetchWindow? }}`; each page supplies its route and, if paginated, a function returning the ids of a window. `FormView` names no model.
- The id list is a snapshot, like Odoo: a record edited so that it no longer matches the filter keeps its position until the user returns to the list.
- Page boundary: request the adjacent window widened by up to 10 held rows (never more than are held). A held row next to the new ones proves nothing was skipped; if records left the list and no held row does that, read once more, further back by the number that left. If it is still unproven, place the step by the totals (exact when nothing changed beyond the held window) and tell the user that records may have been passed over. With nothing removed, a forward step goes on from the loaded rows, reading once more if added rows filled the window. Additions can still make a step repeat (forward) or pass over (back) records, with that warning.
- History entries are stamped with the signed-in user; another user's entry is ignored, so a later sign-in in the same tab restores nothing.
- Grouped list: a fetched window is grouped with the same `groupByFields`, matching what the list page would show for it.
- Previous/next use `replace` navigation and keep `?tab=`; browser Back returns to the list in one step. A step past either end continues from the other end (a paginated list fetches its first or last page); buttons are disabled only for a list of one and while saving or loading a window, and a failed window fetch shows an alert. Their look is the options menu trigger's shared class.
- `AppLayout` already keys the routed page by pathname (#272), so no draft or dialog state crosses records. Each step therefore remounts the page: the history state names the pager button used, and `RecordPager` focuses it again.
- `utils/recordPager.ts` holds the snapshot rules: at most 1,000 ids (about 40 KB of UUIDs); a longer unpaginated list keeps those around the opened record.
- Late results: an archive, delete or leave navigates only while its record's view is still mounted (`useIsMounted`); query invalidation runs regardless. Delete and leave navigate with `replace`. A record removed after the user already stepped on stays in that snapshot of ids, and stepping to it shows the not-found card.
- Dirty draft: the pager goes through the same "Discard unsaved changes?" dialog as the back arrow. #183 is not needed; browser Back and sidebar stay unguarded until it. #183 must not prompt a second time after Discard.
- Tab switches and other same-record `setSearchParams` calls pass the current `state`.
- No history state (deep link, notification, refreshed new tab, link from a related record): no pager, back link as today.
- Deleted or forbidden neighbour: the normal not-found card, which keeps the pager so the user can move on. Deleting the current record returns to the restored list, as today.
- List restore: the list writes its view (`SearchBar` domain, sort, group-by, offset) into its own history entry with `replace`, and the back link passes it back. Its initial query state must be built from it, otherwise `usePagination`'s `resetKey` returns to offset 0. The restored offset is that of the window holding the current record (browser Back restores the window the list showed when left). Scroll position is not restored.
- Layout: the header action group may wrap, so a long clean header never widens a phone. While Save shows, below `sm` the position is visually hidden, keeping the five 36 px buttons (the size of the options menu trigger) on one row at 320 px.

## Risks / Trade-offs

- Wide touch (every list and detail page): each page is a small adapter, and tests run per source.
- `total` is the value at load or last window fetch.
