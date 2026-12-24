## ADDED Requirements

### Requirement: Escape closes the filter editor

While the filter editor is open, focus SHALL be inside it and Escape SHALL close it, discarding unapplied edits and keeping applied filters, exactly like its close button. Escape that closes an inner control SHALL NOT also close the editor. Focus SHALL then return to the search controls.

#### Scenario: Escape discards the draft

- **WHEN** the user adds a condition in the editor and presses Escape
- **THEN** the editor closes, the applied chips are unchanged and focus is on a search control

### Requirement: Active filters never grow the search bar

The search bar SHALL keep its single-row height with any number of active filters. Chips SHALL sit in one non-wrapping row that scrolls sideways inside the bar, with the search icon and filter menu button fixed, long chip text truncated, every remove button reachable by scrolling, and no page-level horizontal overflow. Below the small breakpoint a single chip SHALL NOT fill the whole row.

#### Scenario: Many long chips on a phone

- **WHEN** eight filters with long values are active at 320 px
- **THEN** the bar has the same height as with none, and the last chip can be scrolled to and removed

#### Scenario: Adding a chip from the input

- **WHEN** the user adds a filter from the search input and the chips overflow the row
- **THEN** the input stays visible
