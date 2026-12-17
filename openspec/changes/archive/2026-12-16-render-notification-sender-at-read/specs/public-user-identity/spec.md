## MODIFIED Requirements

### Requirement: Public identity shape on every cross-user surface

`toPublicUser` and `publicUserSelect` SHALL be the only way a user is serialized to another user, yielding `{ id, username, nickname, displayName }` with no email, phone, avatar or auth fields. They SHALL be applied to: users search, group members (web, `/v1`, MCP), debts counterparties and person balances, settlement requests, shared-expense owner and participants, and notification text. App-user participants SHALL render the live public label rather than the stored `participantName` snapshot; manual participants keep their owner-entered name. Notifications created with a sender SHALL store the sender id and render the sender's current label when listed; notifications created before the sender id existed keep their stored text. The web SHALL stop rendering emails and SHALL search debts by username.

#### Scenario: No email or phone via any surface
- **WHEN** a user views search results, group members, debts, settlements, shared expenses and notifications of another user, through web, `/v1` and MCP
- **THEN** no response contains that user's email or phone

#### Scenario: Live label
- **WHEN** an app-user participant changes nickname, username or visibility
- **THEN** shared expenses and notifications created with a sender show the new label, while notifications without a sender id keep their stored text

#### Scenario: Sender switches to username-only
- **WHEN** a sender with `username_and_name` triggers a notification and then switches to `username_only`
- **THEN** the recipient's notification list shows `@username` and no longer the name

#### Scenario: Group member add response
- **WHEN** an admin adds a member
- **THEN** the response contains the public identity only
