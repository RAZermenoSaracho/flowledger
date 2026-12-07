## ADDED Requirements

### Requirement: Group admins manage member roles

A Group SHALL have one or more admins. In an active Group an admin SHALL be able to promote a member to admin and demote an admin to member from the members list. Removing, demoting or leaving as the last remaining admin SHALL be refused with a visible error and the membership SHALL stay unchanged; the Group is then archived or deleted instead. Nobody SHALL be promoted automatically.

#### Scenario: Promote a member
- **WHEN** an admin chooses Make admin for a member
- **THEN** the member's role becomes admin

#### Scenario: Last admin cannot demote or leave
- **WHEN** the only admin demotes themself, is removed, or leaves
- **THEN** the request is refused with the last-admin message and the roles are unchanged

#### Scenario: Second admin allows leaving
- **WHEN** a Group has two admins and one leaves
- **THEN** the departure succeeds and the other remains admin

### Requirement: Group members are managed from action menus

In the web Group page members SHALL be listed as record cards (name and username, role as subtitle) rather than a table, and each member card SHALL offer a three-dot actions menu, only for admins of an active Group, with Make admin for a member, Make member for an admin, and Remove member (after confirmation) for any member other than the viewer. Any member SHALL be able to choose Leave group from the Group actions menu after confirmation; on success the viewer returns to the Groups list, and a last-admin refusal SHALL be shown and leave the page unchanged.

The Members tab SHALL follow the Group categories layout: a header with the title and count, a search bar filtering members by name, username or role, and, for admins of an active Group only, a "+" button that opens an Add member modal containing the app-user search and add flow. Adding a member SHALL close the modal; Escape and Cancel SHALL close it without adding.

#### Scenario: Admin adds a member from the modal
- **WHEN** an admin chooses "+", searches for an app user and chooses Add member
- **THEN** the member is added, the modal closes and the members list refreshes

#### Scenario: Admin removes a member
- **WHEN** an admin chooses Remove member for another member and confirms
- **THEN** the member is removed and the members list refreshes

#### Scenario: Member leaves
- **WHEN** a member chooses Leave group and confirms
- **THEN** they return to the Groups list

#### Scenario: Last admin cannot leave from the menu
- **WHEN** the only admin confirms Leave group
- **THEN** the last-admin message is shown and the viewer stays on the Group page
