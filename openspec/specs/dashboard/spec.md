# dashboard Specification

## Purpose
TBD - created by archiving change fix-dashboard-chart-axis. Update Purpose after archive.

## Requirements

### Requirement: Dashboard cashflow chart uses compact money axis labels

The Dashboard monthly cashflow chart SHALL label its Y-axis ticks with the compact money format in the viewer's currency so labels never overflow the chart at large values.

#### Scenario: Large Dashboard value
- **WHEN** the Dashboard monthly cashflow chart has a value of 1,234,567
- **THEN** its Y axis ticks use compact labels such as "$1.2M" and none contain thousands separators
