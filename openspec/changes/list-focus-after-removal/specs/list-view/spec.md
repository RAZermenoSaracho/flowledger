## ADDED Requirements

### Requirement: Focus stays in the list when a focused row leaves it
When the row holding focus leaves a shared list view, or its record is deleted on the record page and the user returns to the list, focus SHALL move to the row now at that position, else the previous row, else the list heading, after any dialog has closed. The focus SHALL be visible whether the action was taken by keyboard, mouse or touch. A user who has since focused or pressed something else SHALL NOT be moved.

#### Scenario: A card is deleted from the list
- **WHEN** a user deletes, archives or leaves a record from its card
- **THEN** the next card, or the previous one if it was the last, has a visible focus ring

#### Scenario: A record is deleted on its own page
- **WHEN** a user opens a record from a list, deletes it there and returns to the list
- **THEN** the card that took its place has a visible focus ring, and Tab continues from it

#### Scenario: The only card goes
- **WHEN** the list becomes empty
- **THEN** focus is on the list heading

#### Scenario: The user moves on
- **WHEN** the user focuses or presses something outside the list before its rows change
- **THEN** focus is not moved
