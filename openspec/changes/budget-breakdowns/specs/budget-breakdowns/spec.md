## ADDED Requirements

### Requirement: Breakdowns reconcile with their figure

The system SHALL explain each budget and report category amount with lines computed like the amount itself, whose shown values, with an explicit rounding line when needed, add up exactly to it. Unknown rates and dates SHALL appear as unknown, never as zero.

#### Scenario: Rounded rows differ from the total
- **WHEN** the rounded records of a line do not add up to its rounded subtotal
- **THEN** the difference is shown as "Rounding"

### Requirement: Group budget breakdowns protect other members

The system SHALL list only the viewer's own records of a group budget and one amount for everyone else's, without records, names, categories or currencies.

#### Scenario: A non-member asks
- **WHEN** a user outside the group asks for the breakdown
- **THEN** the category is not found
