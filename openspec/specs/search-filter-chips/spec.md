# search-filter-chips Specification

## Purpose
Defines keyboard removal of active filter chips in the search bar.

## Requirements

### Requirement: Backspace removes the last chip from an empty search input

When the `SearchBar` search input is empty and has focus, pressing Backspace SHALL remove the last chip (the last group-by chip if any, otherwise the last filter chip) and keep focus in the input. When the input contains text, or a modifier key is held, or an IME composition is active, Backspace SHALL only edit text. Delete in the search input SHALL only edit text, because no chip follows the caret.

#### Scenario: Remove the last chip

- **WHEN** the input is empty with two filter chips and the user presses Backspace
- **THEN** the second chip is removed, the first remains, and focus stays in the input

#### Scenario: Text editing preserved

- **WHEN** the input contains "caf" and the user presses Backspace
- **THEN** the input contains "ca" and no chip is removed

#### Scenario: No chips

- **WHEN** the input is empty with no chips and the user presses Backspace
- **THEN** nothing changes

### Requirement: Held keys remove at most one chip

A repeated keydown from a held Backspace or Delete key SHALL NOT remove a chip.

#### Scenario: Held Backspace

- **WHEN** the user holds Backspace in an empty input with three chips
- **THEN** exactly one chip is removed

### Requirement: Focused chips respond to Backspace and Delete

When a chip's remove button has focus, Backspace and Delete SHALL remove that chip, like Enter and Space. Focus SHALL then move to the search input, or to the filter menu button when there is no search input.

#### Scenario: Delete on a focused chip

- **WHEN** a chip's remove button has focus and the user presses Delete
- **THEN** that chip is removed and focus moves to the search input

### Requirement: Chip removal is announced

Each keyboard or pointer removal of a chip SHALL be announced through a polite live region as "Removed {chip text} filter".

#### Scenario: Announcement

- **WHEN** a chip is removed
- **THEN** the live region contains "Removed {chip text} filter"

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
