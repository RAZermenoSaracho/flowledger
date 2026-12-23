## ADDED Requirements

### Requirement: Transaction Delete lives in the actions menu

A transaction list row SHALL offer Delete only inside its three-dot actions menu at every viewport width, and SHALL keep the existing confirmation before deleting. A failed deletion SHALL be reported as an alert on the list.

#### Scenario: Wide screen

- **WHEN** the Transactions list is shown on a desktop-width screen
- **THEN** no Delete button is visible on a row, and the row's menu contains Delete

#### Scenario: Delete fails

- **WHEN** the user confirms a delete and the server rejects it
- **THEN** the row remains and an alert shows the server message
