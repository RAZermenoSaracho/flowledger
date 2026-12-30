## REMOVED Requirements

### Requirement: Queries can't reach private fields through relations

**Reason**: Replaced by a stricter rule that accepts listed fields only.

**Migration**: Use the fields listed in `docs/api/README.md`.

## ADDED Requirements

### Requirement: List queries accept documented fields only

A list query SHALL filter, sort and group only on the field paths documented for that list, matched exactly, and SHALL NOT choose what a result includes.

#### Scenario: Undocumented field
- **WHEN** a query names a field path that the list does not document
- **THEN** the response is 400 and the list is not queried with it

#### Scenario: Documented field
- **WHEN** a query sorts or filters on a documented field
- **THEN** the list answers it
