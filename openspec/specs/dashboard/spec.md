# dashboard Specification

## Purpose
Defines how the Dashboard presents the viewer's financial overview, including its summary charts, so figures stay readable at any magnitude and viewport.

## Requirements

### Requirement: Dashboard cashflow chart uses compact money axis labels

The Dashboard monthly cashflow chart SHALL label its Y-axis ticks with the compact money format in the viewer's currency so labels never overflow the chart at large values.

#### Scenario: Large Dashboard value
- **WHEN** the Dashboard monthly cashflow chart has a value of 1,234,567
- **THEN** its Y axis ticks use compact labels such as "$1.2M" and none contain thousands separators

### Requirement: Dashboard income and expenses cover the current month

The Dashboard SHALL show income and net expenses for the current calendar month in the user's active time zone, name that period next to the figures, and state that amounts in other currencies are converted at current rates.

#### Scenario: Month bounds
- **WHEN** the Dashboard is opened during a month
- **THEN** only transactions of that local month are counted and the month is named

### Requirement: Dashboard shows estimated net worth instead of a cash balance

The Dashboard SHALL show the financial overview net worth labelled as an estimate and SHALL NOT present income minus expenses as a balance. It SHALL show the overview's partial exclusions, awaiting-acceptance count and disclosures.

#### Scenario: Partial net worth
- **WHEN** an item has no price or exchange rate
- **THEN** the figure is marked partial and the excluded items are named

### Requirement: Dashboard chart matches its cards

The monthly cashflow chart SHALL plot income and net expenses as the Reports page does by default.

#### Scenario: Reimbursed expense
- **WHEN** an expense of the month was partly reimbursed
- **THEN** the month's expense point equals the net expenses card

### Requirement: Dashboard never shows placeholder figures

Each Dashboard block SHALL show a loading state until its data arrives and an error message when its request fails, independently of the other blocks.

#### Scenario: Summary fails
- **WHEN** the summary request fails
- **THEN** an error is shown, no zero amount is rendered for income or expenses, and the other blocks still render
