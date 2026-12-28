## ADDED Requirements

### Requirement: Transaction Delete lives in the actions menu

A transaction list row SHALL offer Delete only inside its three-dot actions menu at every viewport width, and SHALL keep the existing confirmation before deleting. A failed deletion SHALL keep the confirmation dialog open and report the server message as an alert inside it; dismissing or reopening the dialog SHALL clear it.

#### Scenario: Wide screen

- **WHEN** the Transactions list is shown on a desktop-width screen
- **THEN** no Delete button is visible on a row, and the row's menu contains Delete

#### Scenario: Delete fails

- **WHEN** the user confirms a delete and the server rejects it
- **THEN** the dialog stays open with an alert showing the server message, and the row remains
