## MODIFIED Requirements

### Requirement: Group categories use the shared category cards

The Categories tab SHALL render Group categories with the same category card and form as the global Categories page: color indicator, name, type, an Archived badge, and a compact options menu with Archive or Restore, and Delete for Group admins of an active Group. Non-admins and archived Groups SHALL see the cards without the menu. For those admins, clicking a card SHALL turn it into its editor in place, leave the other cards unchanged, and allow only one card in edit at a time: while a card is being edited the others SHALL NOT open. Save and Cancel act only on that card. A compact "+" button in the tab header (admins, active Group) SHALL open a modal with the shared category form. The new category SHALL be created in the current Group without choosing it. The modal SHALL close on success and refresh the list, and SHALL stay open showing the error on failure. Cancel and Escape SHALL close the modal, asking "Discard unsaved changes?" first when a field was changed. Edits remain immediate and never touch the Group draft, and server authorization is unchanged.

#### Scenario: Edit in place
- **WHEN** an admin clicks the second of three category cards
- **THEN** the second card becomes the editor in its position and the first and third cards are unchanged

#### Scenario: Another card while editing
- **WHEN** a card is being edited and the admin clicks another card
- **THEN** the other card does not open and the typed input is kept

#### Scenario: Create through the modal
- **WHEN** an admin presses "+", enters a name and saves
- **THEN** the category is created in this Group, the modal closes and the new card appears

#### Scenario: Create error keeps the modal
- **WHEN** creation fails (for example, a duplicate name)
- **THEN** the modal stays open with the error and the entered values

#### Scenario: Member without admin role
- **WHEN** a non-admin member opens the Categories tab
- **THEN** cards are shown without an options menu or "+" button, and are not clickable
