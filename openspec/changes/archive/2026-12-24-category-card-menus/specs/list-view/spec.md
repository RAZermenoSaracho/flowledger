## ADDED Requirements

### Requirement: Category card actions use the card menu

Personal and group category cards SHALL offer Archive or Restore, and Delete, only from the card's three-dot menu at every viewport width, with no standalone buttons and no Edit item. A user who may not change the category SHALL see no menu.

#### Scenario: Wide screen

- **WHEN** a user who may edit a category views its card on a desktop
- **THEN** the card shows the menu button and no Archive or Delete buttons

#### Scenario: Read-only user

- **WHEN** a user may not change a group's categories
- **THEN** the cards show no menu
