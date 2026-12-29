## ADDED Requirements

### Requirement: Card credits survive card deletion

Deleting a credit card SHALL NOT turn its income into earned income. Each income row of the card SHALL be marked `fromDeletedCard` without changing its `updatedAt`, and every income total SHALL exclude income that has no account and has the mark or a `creditCardKind`. Editing such a row SHALL keep its kind while it has no account; assigning an account SHALL clear the mark. Clients SHALL NOT set the mark. Account balances and other users' records SHALL NOT change.

#### Scenario: Delete a card with credits
- **WHEN** a card with 300 `payment` income and 70 unclassified income is deleted
- **THEN** income in the summary, category, cashflow, savings rate and transaction summary is unchanged

#### Scenario: Former card
- **WHEN** an account that stopped being a credit card is deleted
- **THEN** its income is still counted as income
