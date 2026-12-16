## ADDED Requirements

### Requirement: Balance rows link to their Shared Expense

In the person balance detail, every debt row in "They Owe Me" and "I Owe Them" SHALL show a "View shared expense" link to `/debts/shared-expenses/<id>` using the debt's real `sharedExpenseId`, never a title match. A row without a `sharedExpenseId` SHALL show no link. A target the viewer cannot see or that no longer exists SHALL show the Shared Expense not-found state. On large screens "Request Selected" SHALL sit at the far right of the batch action row, as "Settle Selected" does.

#### Scenario: Open the related Shared Expense
- **WHEN** the viewer activates "View shared expense" on a balance row
- **THEN** the Shared Expense record view of that debt's shared expense opens

#### Scenario: Debt without a shared expense id
- **WHEN** a debt row has no `sharedExpenseId`
- **THEN** no link is shown
