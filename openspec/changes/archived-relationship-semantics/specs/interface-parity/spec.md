## ADDED Requirements

### Requirement: Archived records stay in history and leave new choices
Web, REST, `/v1` and MCP SHALL treat the archived state of an account, category or group identically across relationship fields (transaction category, expense-offset category, group category, staged imported-transaction category, provider-account link, notification model binding). Archiving SHALL never alter existing links. A new link, or a link changed to a different record, to an archived record SHALL fail with 400 on every surface. A link equal to the stored value SHALL be accepted even when the record is archived, so unrelated edits succeed. A reactivated record SHALL be linkable again. Ownership and group membership SHALL be enforced on every write, archived or not, and a missing or foreign record SHALL return the same not-found or 400 shape as before.

#### Scenario: Unrelated edit of a record with an archived category
- **WHEN** a transaction whose category, expense-offset category or group category is archived is edited (name, notes, or the same category id resent) through web, REST, `/v1` or MCP
- **THEN** the update succeeds and the historical link is kept

#### Scenario: Transaction in an archived group
- **WHEN** a transaction of an archived group is edited without changing its group or category
- **THEN** the update succeeds

#### Scenario: New or changed link to an archived record
- **WHEN** a request creates or re-points a relationship to an archived account, category or group on any surface
- **THEN** it fails with 400 and nothing changes

#### Scenario: Import or link against an archived account
- **WHEN** a staged row whose linked account is archived is imported, or a provider account is linked to an archived account, on any surface
- **THEN** it fails with 400 and nothing is created

#### Scenario: Reactivation
- **WHEN** an archived record is restored
- **THEN** it is linkable and selectable again

#### Scenario: Another user's archived record
- **WHEN** a user references a record owned by someone else, archived or not
- **THEN** the response is identical to the one for a missing record

### Requirement: Web selectors omit archived records except the selected one
Every web selector that offers accounts, categories or groups for a relationship field (settlement account, imported-transaction category and batch category, notification model slot binding, and the transaction form fields) SHALL omit archived records and SHALL keep the field's current archived value visible and selected, labelled "(archived)".

#### Scenario: Settlement account choices
- **WHEN** a settlement approval or direct settlement lists accounts
- **THEN** archived accounts are not offered

#### Scenario: Imported transaction category
- **WHEN** a staged row's category is archived
- **THEN** the row shows it selected as "Name (archived)", other archived categories are not offered, and the batch category select omits archived categories

#### Scenario: Selected archived value after edits
- **WHEN** the user edits another field of a record whose selected relationship is archived
- **THEN** the selected value is unchanged and still displayed
