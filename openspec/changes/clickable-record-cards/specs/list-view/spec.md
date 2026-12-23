## ADDED Requirements

### Requirement: Record cards open their record

A list card whose record has a detail view or edit form SHALL open it when the user clicks or taps anywhere on the card outside its other controls, and SHALL expose exactly one keyboard-focusable link or button for that action with a visible focus indicator. Interactive elements SHALL NOT be nested. The card SHALL NOT offer a separate Edit action for the same destination.

#### Scenario: Click the card body

- **WHEN** the user clicks the date or amount of a transaction row
- **THEN** the transaction view opens

#### Scenario: Actions menu

- **WHEN** the user opens the row's menu or chooses a menu item
- **THEN** the record view does not open

#### Scenario: Keyboard

- **WHEN** the user tabs to the record name and presses Enter
- **THEN** the record view opens

#### Scenario: Category without a detail page

- **WHEN** a user who may edit a category clicks its card
- **THEN** the existing inline edit form opens

#### Scenario: Another card while editing

- **WHEN** a category card is being edited and the user clicks another category card
- **THEN** the other card does not open and the typed input is kept

#### Scenario: Read-only card

- **WHEN** the user may not edit a category
- **THEN** its card is not clickable
