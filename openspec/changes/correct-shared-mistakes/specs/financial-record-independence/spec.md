## MODIFIED Requirements

### Requirement: Transaction delete confirmation states that shared records are preserved
A transaction without consequences for other people SHALL keep the one-step delete confirmation. When there are consequences, the same dialog SHALL list them, put initial focus on Cancel and offer "Delete and cancel shares" (default), "Only remove my record" with its consequences, and "Cancel". It SHALL say that a deleted transaction cannot be restored.

#### Scenario: Delete from the list or the detail page
- **WHEN** the user chooses Delete on a transaction in the list or on its detail page
- **THEN** the same confirmation appears and Cancel deletes nothing

#### Scenario: Shared transaction
- **WHEN** the owner deletes a transaction with an accepted share
- **THEN** the dialog shows who stops owing, who is owed back and both actions, and nothing is deleted before the choice

#### Scenario: Only remove my record
- **WHEN** the owner confirms "Only remove my record"
- **THEN** the shares, debts and payments are unchanged, the shared expense is detached and each accepted share still counts in the month of the original expense

### Requirement: The owner can delete a shared expense without touching transactions

Only the owner SHALL delete a shared expense (`DELETE /shared-expenses/:id`, `DELETE /v1/shared-expenses/:id`, MCP `delete_shared_expense`), after confirmation when there are consequences. Shares that were accepted or paid, or have settlement requests, SHALL be cancelled and the expense kept with status `cancelled`; an expense with none SHALL be removed. Every `Transaction` SHALL remain and the operation SHALL be atomic and Serializable. Another user SHALL get 404.

#### Scenario: Expense with paid shares
- **WHEN** the owner deletes an expense with accepted and paid shares and confirms
- **THEN** the expense, rows and settlement requests remain, every share is 0, paid amounts are owed back and participants are notified

#### Scenario: Nothing accepted
- **WHEN** the expense has only proposed or rejected shares
- **THEN** it is removed as before

#### Scenario: Non-owner
- **WHEN** a participant deletes the expense id
- **THEN** the response is 404 and nothing changes
