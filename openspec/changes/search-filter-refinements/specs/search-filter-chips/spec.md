## ADDED Requirements

### Requirement: Escape closes the filter editor

While the filter editor is open, focus SHALL be inside it and Escape SHALL close it, discarding unapplied edits and keeping applied filters, exactly like its close button. Escape that closes an inner control SHALL NOT also close the editor. Focus SHALL then return to the search controls.

#### Scenario: Escape discards the draft

- **WHEN** the user adds a condition in the editor and presses Escape
- **THEN** the editor closes, the applied chips are unchanged and focus is on a search control

### Requirement: Active filters fit narrow screens

At viewport widths from 320 px up to the small breakpoint, every active filter chip SHALL be fully within the search control, long text truncating, with its remove button visible and no page-level horizontal overflow.

#### Scenario: Long chips on a phone

- **WHEN** three filters with long values are active at 320 px
- **THEN** all three remove buttons are visible without horizontal scrolling
