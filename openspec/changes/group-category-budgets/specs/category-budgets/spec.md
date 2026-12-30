## MODIFIED Requirements

### Requirement: Monthly limit on a personal expense category
The system SHALL let a user set, change and clear one monthly limit on their own non-archived personal expense category through the category update on the web, REST, `/v1` and MCP. The limit SHALL be greater than zero and SHALL be stored with the currency it was entered in. Income categories SHALL be rejected with 400; a missing or foreign category SHALL be not found.

#### Scenario: Set and clear
- **WHEN** a user sets 5000 on their expense category and later sends `null`
- **THEN** the budget is listed with limit 5000 and then no longer listed

#### Scenario: Foreign category
- **WHEN** a user sets a limit on another user's category
- **THEN** the response is not found and nothing changes

## ADDED Requirements

### Requirement: Monthly limit on a group expense category
The system SHALL let only a group admin set, change and clear one shared monthly limit on an active expense category of an active group, through the same category update on every surface. A limit SHALL be stored with the group currency, refused while the group has none, and refused when the currency sent with it is not that currency. Every member SHALL be able to read them; anyone else, including a former member, SHALL NOT see them on any surface.

#### Scenario: Member cannot edit
- **WHEN** a non-admin member or an outsider sets a limit on a group category
- **THEN** the response is not found and nothing changes

#### Scenario: No group currency
- **WHEN** an admin sets a limit while the group has no currency
- **THEN** the request is rejected with 400 naming the setting

#### Scenario: Former member
- **WHEN** a former member reads their own transaction filed in a budgeted category
- **THEN** no limit is included

### Requirement: Group budget progress
For a group the system SHALL report each counted limit's spent, remaining and percentage for the current month of one group time zone (its earliest admin's profile zone, else UTC, whatever a viewer requests), naming the zone, and a total that is always the sum of those limits and their spending. Spent SHALL count every expense filed in the group, shared or not, once at full amount, minus expense offsets, ignoring transfers, accepted shares and records marked as settlements. A foreign expense SHALL count the amount charged to the paying member's account when that account is in the group currency, else its original amount converted, once per currency. Spending outside counted limits SHALL be reported separately. Missing and outdated rates SHALL be labelled. Personal budgets, balances and net worth SHALL NOT change.

#### Scenario: Aggregate
- **WHEN** limits are 5000 and 3000 and spending is 4000 and 1000
- **THEN** the total is limit 8000, spent 5000, remaining 3000, 62.5 percent

#### Scenario: Shared and settled expense
- **WHEN** a member pays a 1000 expense shared with another who accepts and settles 500
- **THEN** spent is 1000 before and after, whatever categories were chosen at settlement

#### Scenario: Charged foreign purchase
- **WHEN** a member pays a USD 100 expense from an MXN account that was charged 1700, in an MXN group
- **THEN** spent is 1700

#### Scenario: Marked settlement
- **WHEN** a member marks a group record as a settlement
- **THEN** it no longer counts

#### Scenario: Over budget category under total
- **WHEN** one category exceeds its limit and the total does not
- **THEN** that category still shows over budget

#### Scenario: Unbudgeted spending
- **WHEN** the group spends 200 in a category without a limit
- **THEN** spending outside limits is 200 and the total spent is unchanged

#### Scenario: New month
- **WHEN** the calendar month changes
- **THEN** limits remain and only the new month's transactions count

#### Scenario: Members in different zones
- **WHEN** two members in different time zones read the budget
- **THEN** they receive the same month and figures

#### Scenario: Sharing removed after settling
- **WHEN** the payer removes sharing from a settled expense
- **THEN** neither settlement transaction is counted, because both stay marked

### Requirement: Limits in a former currency are not counted
When a limit's currency differs from the group currency the system SHALL keep its amount and currency, leave it out of the total, list it as pending and mark the total partial until an admin re-enters it or the currency is restored.

#### Scenario: Change and restore
- **WHEN** an admin changes the group currency from MXN to USD and later back
- **THEN** the MXN limit is pending with its original amount meanwhile and counts again afterwards

### Requirement: Group totals expose no transaction details
Group budget responses, notes and errors SHALL contain only category names, limits, the month and sums, never another member's identity, transaction name, description, date or id, or the currencies of their transactions. The system SHALL tell a member that group expenses count toward totals visible to all members where they file one and on the group budget.

#### Scenario: Unshared expense
- **WHEN** a member files an unshared expense in a group category and another member reads the budget
- **THEN** the sum includes it and the response names nothing about it
