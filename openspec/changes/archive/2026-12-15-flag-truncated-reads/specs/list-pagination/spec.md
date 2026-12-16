## ADDED Requirements

### Requirement: Truncated unpaginated transaction reads are disclosed
When a transaction list request carries no pagination and more rows match than the maximum page size, the response SHALL set `meta.truncated` to `true`; otherwise it SHALL be `false`.

#### Scenario: Matches exceed the maximum page size
- **WHEN** an unpaginated transaction list matches more rows than the maximum page size
- **THEN** the response contains the maximum page size of rows and `meta.truncated` is `true`

#### Scenario: Matches fit
- **WHEN** an unpaginated transaction list matches exactly the maximum page size
- **THEN** `meta.truncated` is `false`
