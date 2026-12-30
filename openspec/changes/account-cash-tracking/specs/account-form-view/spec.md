## ADDED Requirements

### Requirement: Cash tracking control and breakdown
The account page of an `investment` or `crypto` account SHALL offer "Track cash from" with a date, keyboard operable and labelled, part of the form's draft and unsaved-changes warning. Before saving a new or changed date it SHALL show the cash that will result and warn that money already included in the typed cash would count twice if recorded on or after that date. While tracking is on, the cash holding SHALL show the opening cash, the counted movements and a link to those records, and the two figures SHALL add up to the cash shown.

#### Scenario: Breakdown
- **WHEN** a tracked account shows 1280
- **THEN** the page shows opening 1000, movements +280 and a link to the account's transactions from the start date

#### Scenario: Narrow screens
- **WHEN** the page is viewed at 320 px with large amounts
- **THEN** nothing overflows horizontally
