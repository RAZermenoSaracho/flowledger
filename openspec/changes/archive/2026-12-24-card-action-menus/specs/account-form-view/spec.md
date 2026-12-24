## ADDED Requirements

### Requirement: Account cards carry the account's actions

Each account card on `/accounts` SHALL have a three-dot menu offering the same actions as the account view's menu (Archive, or Restore for an archived account, then Delete), with the same confirmation before deleting and the same error display. Opening the menu or choosing an action SHALL NOT open the account. After an action the user SHALL stay on the list, which refreshes. A refused action SHALL show the server's message on that card, or inside the confirmation dialog while it is open. The menu SHALL stay inside the viewport.

#### Scenario: Archive from the list
- **WHEN** the user chooses Archive on an account card
- **THEN** the account is archived, the list refreshes and the account view is not opened

#### Scenario: Delete from the list
- **WHEN** the user chooses Delete on an account card
- **THEN** no request is sent until the account name is typed and the deletion confirmed

#### Scenario: Refused action
- **WHEN** the server refuses an action taken from a card
- **THEN** its message is shown and the account stays in the list
