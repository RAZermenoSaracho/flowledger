## ADDED Requirements

### Requirement: Card credits are not group income

The group summary SHALL exclude from income the income on `credit_card` accounts and on rows unlinked from a deleted card, like personal reports.

#### Scenario: Card payment tagged to a group
- **WHEN** a group has 1000 income on a checking account, 800 expense and a 500 card payment
- **THEN** its income is 1000 and its balance 200
