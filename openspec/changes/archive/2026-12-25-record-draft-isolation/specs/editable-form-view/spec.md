## ADDED Requirements

### Requirement: Drafts are isolated per record
A record view SHALL NOT show or save the draft, dialog or error of another record. Moving to a different record SHALL start from that record's saved values; changing only the query string SHALL keep the current draft.

#### Scenario: Back to another record with unsaved edits
- **WHEN** the user opens record B, then record A, edits A without saving and goes back to B
- **THEN** B shows its own saved values and Save is not offered

#### Scenario: Tab switch on the same record
- **WHEN** the user edits a record and switches tabs
- **THEN** the edit is still there
