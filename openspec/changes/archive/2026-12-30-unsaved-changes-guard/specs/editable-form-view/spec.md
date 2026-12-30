## MODIFIED Requirements

### Requirement: Unsaved-change protection
While a draft is dirty, the guard SHALL register a `beforeunload` handler and remove it when clean, for every guarded form, the personal and group category create and inline edit forms included. Any in-app navigation to a different path, including the back arrow, app navigation, links, notification clicks and browser Back or Forward, SHALL ask for confirmation once, through the app's in-app confirm dialog and not `window.confirm`, and SHALL navigate and discard the draft only when confirmed. Cancel, tab switches, the redirect after a create, delete or leave, and the redirect to sign-in SHALL NOT ask.

#### Scenario: Close tab with edits
- **WHEN** a user closes or reloads the page with a dirty draft
- **THEN** the browser's unsaved-changes prompt appears

#### Scenario: Back link with edits
- **WHEN** a user activates the back link with a dirty draft
- **THEN** exactly one confirm dialog appears, and the app navigates and discards the draft only if confirmed

#### Scenario: Back link when clean
- **WHEN** a user activates the back link with a clean draft
- **THEN** the app navigates immediately without a dialog

#### Scenario: Sidebar link or browser Back with edits
- **WHEN** a user follows an app link or uses browser Back with a dirty draft
- **THEN** the confirm dialog appears, and Keep editing leaves the page and the edits intact

#### Scenario: Saving a new record
- **WHEN** a new record is saved and the app opens it
- **THEN** no dialog appears

#### Scenario: Deleting with edits
- **WHEN** a user confirms deletion of a record with a dirty draft
- **THEN** the app leaves without a second dialog

#### Scenario: Category edit card with edits
- **WHEN** a user follows an app link while an inline category edit has unsaved changes
- **THEN** the same confirm dialog appears

#### Scenario: Category create form with input
- **WHEN** a user leaves with a filled personal or group category create form
- **THEN** the same confirm dialog appears, and Cancel on the personal form does not ask (closing a filled group create modal asks through the app's confirm dialog)

#### Scenario: Group tab switch with category input
- **WHEN** a user switches group tabs with unsaved category input
- **THEN** no dialog appears, the input is still there on return, and leaving the group still asks

#### Scenario: Group form and group category edits together
- **WHEN** a user leaves a group with unsaved group or category input
- **THEN** exactly one confirm dialog appears

#### Scenario: Leaving during a save
- **WHEN** a user leaves a dirty form while its save is in flight
- **THEN** the dialog says the changes may still be saved, not that they will be lost

#### Scenario: The save succeeds while the dialog is open
- **WHEN** the save of an existing or new record succeeds before the user answers
- **THEN** the app continues to where the user was going, without the redirect to the new record

#### Scenario: Typed during a create that then succeeds
- **WHEN** the dialog is open, a create succeeds and text typed during the save is unsaved
- **THEN** the dialog says that text will be lost and offers the saved record or the chosen page, never the create form, and one record exists

#### Scenario: Clean draft
- **WHEN** the draft is clean
- **THEN** no guard or confirm appears
