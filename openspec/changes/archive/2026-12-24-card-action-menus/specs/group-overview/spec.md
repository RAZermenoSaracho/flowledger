## ADDED Requirements

### Requirement: Group cards carry the group's actions

Each group card on `/groups` SHALL have a three-dot menu offering the same actions as the group view's menu: Archive (or Restore for an archived group) and Delete for admins, and Leave group for every member. Confirmations, refusals and error messages SHALL be the same as in the group view. Opening the menu or choosing an action SHALL NOT open the group. After an action the user SHALL stay on the list, which refreshes. The menu SHALL stay inside the viewport.

#### Scenario: Member without the admin role
- **WHEN** a non-admin member opens a group card's menu
- **THEN** only Leave group is offered

#### Scenario: Leave from the list
- **WHEN** a member chooses Leave group on a card and confirms
- **THEN** the group disappears from the list and the user stays on `/groups`

#### Scenario: Refused action
- **WHEN** the server refuses an action taken from a card
- **THEN** its message is shown and the user stays on the list
