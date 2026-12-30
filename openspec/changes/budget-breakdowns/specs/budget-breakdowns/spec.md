## ADDED Requirements

### Requirement: Breakdowns reconcile with their figure

The system SHALL explain each budget and report category amount with lines computed like the amount itself. Records SHALL keep their exact original amounts and each line SHALL convert one sum per currency; an explicit rounding line covers at most half a minor unit per summed part. Unknown rates and dates SHALL appear as unknown, never as zero.

#### Scenario: Many foreign records
- **WHEN** 1000 records of 0.35 EUR are converted at 1.1549
- **THEN** the line shows EUR 350.00 converted once, with no rounding difference

#### Scenario: A difference rounding cannot explain
- **WHEN** the lines miss the total by more than rounding can
- **THEN** it is not shown as "Rounding", the breakdown is marked as not reconciled and the event is logged without personal data

### Requirement: Records left out as settlements stay visible

The system SHALL say when the viewer's settlement records matching a figure were left out and SHALL link each of them.

#### Scenario: A share was paid back
- **WHEN** a settlement record matches the figure
- **THEN** it is listed as "Settlement, not counted" with a link and is not in the total

### Requirement: Group budget breakdowns protect other members

The system SHALL list only the viewer's own records of a group budget and one amount for everyone else's, without records, names, categories or currencies; price dates and missing currencies SHALL come from the viewer's records only. This SHALL cover category budgets, "All group spending" and "Outside budget limits".

#### Scenario: A non-member asks
- **WHEN** a user outside the group asks for the breakdown
- **THEN** the category is not found
