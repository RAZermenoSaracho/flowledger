## ADDED Requirements

### Requirement: Focus stays in the list when a focused row leaves it
When the row holding focus leaves a shared list view, a keyboard or screen-reader user's focus SHALL move to the row now at that position, else the previous row, else the list heading, after any dialog has closed. When the last input was a mouse or touch press, focus SHALL NOT be moved.

#### Scenario: A card is deleted with the keyboard
- **WHEN** a keyboard user deletes, archives or leaves a record and its card leaves the list
- **THEN** focus is on the next card, or on the previous one if it was the last

#### Scenario: The only card goes
- **WHEN** the list becomes empty
- **THEN** focus is on the list heading

#### Scenario: Pointer user
- **WHEN** the action was taken with a mouse or by touch
- **THEN** focus is not moved
