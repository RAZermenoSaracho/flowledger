## ADDED Requirements

### Requirement: Enum values render as human-readable labels
Web list rows, cards and badges SHALL render snake_case status and type enum values through the shared `formatEnumLabel()` helper (every underscore replaced by a space, first letter capitalized), never as raw values or via CSS `capitalize`. Debt statuses SHALL read "Settled", "Settlement pending (partial)", "Settlement pending (full)" or the humanized status, and the same text SHALL feed the debt search status field.

#### Scenario: Multi-underscore value
- **WHEN** a status such as `pending_manual_review` is rendered
- **THEN** it reads "Pending manual review"

#### Scenario: Debt status chip
- **WHEN** a debt is fully settled
- **THEN** its status label and searchable status text are "Settled"
