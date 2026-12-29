## Why

An owner cannot correct a wrong shared expense. Deleting the transaction leaves everyone owing it, deleting the shared expense erases payments already made, accepted shares cannot be removed and paid shares cannot be lowered.

## What Changes

- A correction changes the share, never a payment. Outstanding is `shareAmount - paidAmount`; when negative, whoever was paid owes the excess back through the existing settlement flow, "already returned" or "keep it".
- **BREAKING**: a DELETE or PATCH with consequences for other people answers 409 `confirmation_required` until resent with the returned `confirm` hash (REST, `/v1`, MCP, web).
- **BREAKING**: deleting a shared transaction or shared expense cancels the shares by default; "Only remove my record" keeps them.
- Cancelled shares stay visible with their original amount, corrections and payments.
- A creditor can undo their own direct settlement alone; the other party is notified and the history is kept.
- The owner can correct the paid amount of a manual participant, who has no settlement records, with the change kept in the history.
- Two nullable columns: `SharedExpenseParticipant.corrections` (JSON) and `SharedExpense.originDate` (PR 3, **pending owner approval**), so a share keeps its month after "Only remove my record". No ledger, no artificial transactions, no backfill.

Requires #295 (`Transaction.isSettlement`: settlement money is never income or expense) and the #296 currency guard.

## Capabilities

### New Capabilities

- `shared-expense-corrections`: correcting and cancelling shares, returning money, confirming consequences, history.

### Modified Capabilities

- `shared-expense-consent`: raising back a previously accepted amount; settled allocations may be lowered.
- `financial-record-independence`: deleting a shared transaction or shared expense.
- `settlement-reversal`: unilateral undo of an own direct settlement.

## Impact

API `shared-expenses`, `debts`, `transactions`, `mcp`, `v1`; shared schemas; web Transactions, Shared expenses and Debts; `docs/domains/sharing/`, `docs/api/`; two additive migrations.
