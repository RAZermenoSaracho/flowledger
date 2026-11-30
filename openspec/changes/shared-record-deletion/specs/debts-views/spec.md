## ADDED Requirements

### Requirement: Deleting settlements and shared expenses is confirmed and explained

The creditor SHALL see a delete action on approved settlement rows, and the owner SHALL see a delete action on the Shared Expense record view. Both SHALL use `ConfirmDialog`; the shared-expense dialog SHALL require typing the expense title and SHALL state exactly what disappears (participants, shares, payment history, settlements) and what remains (all transactions). Server errors SHALL be shown on the page. Rows the server refuses as never applied SHALL stay visible as history. A notification for a deleted expense SHALL open `/debts`, and the Debts page SHALL tolerate unknown `sharedExpenseId` and `debtId` query params. The settlement context SHALL NOT appear on the related tab of a transaction once its settlement is deleted, and the related tab SHALL tolerate a relation without a request. Status: owner-approved (2026-11-30).

#### Scenario: Creditor deletes a settlement
- **WHEN** the creditor confirms deleting an approved settlement
- **THEN** the debt shows the restored outstanding amount and the row is gone

#### Scenario: Owner deletes an expense
- **WHEN** the owner types the title and confirms
- **THEN** the expense disappears from both users' lists and their transactions remain

#### Scenario: Stale notification
- **WHEN** a participant opens a notification for a deleted expense
- **THEN** the app opens `/debts` without an error
