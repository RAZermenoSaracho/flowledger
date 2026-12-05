## ADDED Requirements

### Requirement: Chart money axes use compact labels

Dashboard and Reports cashflow chart value axes SHALL label ticks with the compact money format in the viewer's currency so labels stay inside the chart at large values.

#### Scenario: Large Dashboard value
- **WHEN** the Dashboard cashflow chart has a value of 1,234,567
- **THEN** its Y axis ticks use compact labels such as "$1.2M" and none contain thousands separators
