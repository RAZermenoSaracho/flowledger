# category-budgets Specification

## Purpose
Define monthly spending limits on personal expense categories and the progress reported against them.

## Requirements

### Requirement: Monthly limit on a personal expense category
The system SHALL let a user set, change and clear one monthly limit on their own non-archived personal expense category through the category update on the web, REST, `/v1` and MCP. The limit SHALL be greater than zero and SHALL be stored with the currency it was entered in. Group and income categories SHALL be rejected with 400; a missing or foreign category SHALL be not found.

#### Scenario: Set and clear
- **WHEN** a user sets 5000 on their expense category and later sends `null`
- **THEN** the budget is listed with limit 5000 and then no longer listed

#### Scenario: Foreign category
- **WHEN** a user sets a limit on another user's category
- **THEN** the response is not found and nothing changes

### Requirement: Progress matches the category report
For each budget the system SHALL report limit, spent, remaining and percentage for the current month in the effective time zone. Spent SHALL equal the category report's net expense total for that category, month and currency. Remaining SHALL be negative when over budget. The web, `/v1` and MCP (`list_budgets`) SHALL expose the same figures.

#### Scenario: Reimbursed expense
- **WHEN** a 1000 expense in the category has a 400 income recorded with that category as expense offset this month
- **THEN** spent is 600, equal to the report

#### Scenario: Transfer ignored
- **WHEN** a credit card is paid by transfer
- **THEN** no budget changes

#### Scenario: History edit
- **WHEN** a transaction of the month is edited, deleted or backdated
- **THEN** the next read reflects it

### Requirement: Partial figures are labelled
When an amount cannot be converted to the budget currency the system SHALL exclude it, mark that budget and the total as partial, say so in the same `note` sentence on every surface, and still return the others. Budget, spent and remaining amounts SHALL be exact decimal strings.

#### Scenario: Missing rate
- **WHEN** one category has spending in a currency with no available rate
- **THEN** that budget is marked partial, carries the `note`, and the request succeeds

### Requirement: Inactive categories are left out
Budgets of archived categories and of categories that are no longer expense categories SHALL be excluded from the list and the total without erasing the stored limit. Deleting the category SHALL delete the limit.

#### Scenario: Archive and restore
- **WHEN** a budgeted category is archived and then restored
- **THEN** the budget disappears and then returns with the same limit
