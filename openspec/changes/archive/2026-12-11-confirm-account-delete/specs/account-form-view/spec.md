## MODIFIED Requirements

### Requirement: Account actions remain available

The account view SHALL show the account's sync status and sync controls where the account is synced, and SHALL offer archive (or restore) and delete in the header "Record actions" menu. The view SHALL link back with "Back to accounts". Delete SHALL always open, before any delete request is sent (even for an account with no transactions or holdings), an accessible confirmation dialog that states the deletion is irreversible, that the account's transactions are kept but lose their account link (transfers lose that leg) and that its holdings are deleted, recommends archiving and offers "Archive instead", and SHALL require typing the account name before the delete is enabled. After delete the user SHALL return to the accounts list.

#### Scenario: Synced account
- **WHEN** a synced account is opened
- **THEN** its sync status and sync controls are shown

#### Scenario: Archive and restore
- **WHEN** the user archives an active account, or restores an archived one
- **THEN** the account's state changes and the view reflects it without losing a dirty draft

#### Scenario: Delete
- **WHEN** the user types the account name and confirms deleting the account
- **THEN** the account is removed and the user returns to the accounts list

#### Scenario: No request before confirmation
- **WHEN** the user chooses Delete on any account and has not yet confirmed in the dialog
- **THEN** no delete request is sent, and the dialog shows the account's transaction and holding counts from the account list

#### Scenario: Delete not yet confirmed
- **WHEN** the name field does not match the account name
- **THEN** the delete button is disabled

#### Scenario: Archive instead
- **WHEN** the user chooses "Archive instead" in the dialog
- **THEN** the account is archived and not deleted
