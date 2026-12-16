## ADDED Requirements

### Requirement: Cashflow report discloses a truncated read
The monthly cashflow report SHALL include `partial`, `true` when more transactions match than the report reads (the oldest rows are used) and `false` otherwise. REST, `/v1` and MCP SHALL expose the same field, and the web app SHALL show a partial-data notice when it is `true`.

#### Scenario: More matches than the cap
- **WHEN** more transactions match than the report cap
- **THEN** `partial` is `true` and the figure is not presented as complete

#### Scenario: Matches equal the cap
- **WHEN** exactly the cap of transactions match
- **THEN** `partial` is `false`
