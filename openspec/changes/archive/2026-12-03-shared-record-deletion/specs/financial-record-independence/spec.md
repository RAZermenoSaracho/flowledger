## MODIFIED Requirements

### Requirement: Deleting a settlement transaction never reverses the settlement

Deleting a transaction created by an approved settlement SHALL remove only the deleter's transaction and clear only that user's side of the request link and set `linkedTransactionDeletedAt` in the same transaction (direct-settle requests and rows created before this change keep it null). Request status, `paidAmount`, the share, and the other user's transaction, link and balances SHALL be unchanged, in either deletion order, and no debt SHALL be recreated. The API SHALL expose `debtorTransactionDeleted` and `creditorTransactionDeleted`, and the UI SHALL show "Linked transaction deleted". Reversing a settlement is the separate, explicit "Delete settlement" operation, which never touches transactions. Status: approved principle C.

#### Scenario: Debtor deletes first, creditor second
- **WHEN** the debtor deletes their settlement transaction and later the creditor deletes theirs
- **THEN** after each step the other side's transaction and all balances are unchanged, and finally the request is approved with both sides marked deleted and the share still paid

#### Scenario: Creditor first, debtor second
- **WHEN** the order is reversed
- **THEN** the final state is identical

#### Scenario: Unrelated user
- **WHEN** a user who is neither debtor nor creditor deletes the settlement transaction id
- **THEN** the response is 404

## REMOVED Requirements

### Requirement: Deleting a shared expense requires that no other user holds an accepted stake
**Reason**: Owner decision for #197: an owner may delete a shared expense regardless of accepted or paid shares, because shared records are coordination records and no transaction is ever deleted.
**Migration**: Replaced by "The owner can delete a shared expense without touching transactions". Participant removal keeps its settlement guard under `transaction-sharing-conversion`.

## ADDED Requirements

### Requirement: Settlement and shared-expense deletion never touch transactions

Transactions are the only records of real money movement. Deleting a settlement, deleting a shared expense and direct settle SHALL NOT create, modify or delete any `Transaction` or `TransactionRelation` of any user. Existing automatic transaction creation on approval is unchanged. Status: owner-approved (2026-11-30). Tests SHALL compare both users' transactions and relations before and after, one shared service per operation SHALL serve web, REST, `/v1` and MCP, and account balances SHALL be derived only from Transactions.

#### Scenario: Transactions unchanged
- **WHEN** a settlement or shared expense is deleted
- **THEN** every `Transaction` and `TransactionRelation` of both users has the same ids and counts as before

### Requirement: Direct settle records an approved settlement

`settleDebtDirectly` SHALL, in the same transaction as the `paidAmount` compare-and-set, insert an approved `SettlementRequest` for the outstanding amount with null account, category and transaction ids, and SHALL notify the debtor. It SHALL NOT change pending requests; they stay pending. A pending request whose amount exceeds the remaining balance SHALL fail approval with 400 stating the remaining balance (a distinct message when it is 0), change no amount and create no transaction. Direct settle SHALL NOT approve pending requests and remains REST-only. Approval SHALL never exceed the remaining debt and SHALL never adjust the amount; concurrent conflicts SHALL return 409.

#### Scenario: Pending request survives direct settle
- **WHEN** a pending request exists and the creditor settles the debt directly
- **THEN** the request stays pending, one approved row exists for the outstanding amount, and no transaction is created

#### Scenario: Approving after direct settle
- **WHEN** the creditor approves that pending request
- **THEN** the response is 400 naming the remaining balance, and nothing changes

#### Scenario: Concurrent approve and direct settle
- **WHEN** approval and direct settle run concurrently
- **THEN** exactly one succeeds, the other gets 409 and rolls back, and `paidAmount` never exceeds the share

### Requirement: The creditor can delete an applied settlement

`DELETE /settlements/:id` SHALL succeed only for the settlement's creditor on an applied settlement (`isAppliedSettlement`: approved AND (creditor account set OR (debtor and creditor accounts both null))). In one Serializable transaction it SHALL delete the row, decrement `paidAmount` with a compare-and-set, recompute the participant status, reopen the shared expense when it is `settled`, and notify the debtor with `shared_expense_updated` (keeping `sharedExpenseId` and `participantId`). A legacy approved row whose transactions were deleted but whose `creditorAccountId` is set SHALL be deletable. It SHALL return 404 for any other user or a missing row, and 409 when the row is a legacy artifact never applied (approved with a debtor account and no creditor account) or when its amount exceeds `paidAmount`. The settlement's transactions and relations SHALL remain unchanged; the settlement context disappears from the related tab. Legacy direct settles without a row cannot be deleted. Status: owner-approved (2026-11-30).

#### Scenario: Delete reopens a settled debt
- **WHEN** the creditor deletes the approved settlement that fully paid a share
- **THEN** the response is 2xx, `paidAmount` decreases by the amount, the share and expense are no longer settled, the debtor is notified, and all transactions are unchanged

#### Scenario: Debtor or stranger
- **WHEN** the debtor or another user deletes the settlement id
- **THEN** the response is 404 and nothing changes

#### Scenario: Legacy flip artifact
- **WHEN** the creditor deletes an approved row that has a debtor account and no creditor account
- **THEN** the response is 409 with a message that it was never applied, and the row stays as history

#### Scenario: Floor guard
- **WHEN** the amount exceeds the current `paidAmount`
- **THEN** the response is 409 and `paidAmount` is unchanged

#### Scenario: Repeat delete
- **WHEN** the same delete is sent twice
- **THEN** the second response is 404

### Requirement: The owner can delete a shared expense without touching transactions

Only the owner SHALL delete a shared expense (`DELETE /shared-expenses/:id`, `DELETE /v1/shared-expenses/:id`, MCP `delete_shared_expense`), regardless of accepted, partially paid or fully paid shares or settlements. The delete SHALL be atomic and Serializable; the cascade SHALL remove only participants and requests; every `Transaction` SHALL remain. Participants SHALL be notified through `shared_expense_updated` with counts in the message and without `sharedExpenseId`, `participantId` or `transactionId` metadata. Another user SHALL get 404. Status: owner-approved (2026-11-30).

#### Scenario: Expense with paid shares
- **WHEN** the owner deletes an expense with accepted and fully paid shares
- **THEN** the response is 2xx, the expense, participants and requests are gone, all transactions of both users remain, and participants are notified with counts

#### Scenario: Non-owner
- **WHEN** a participant deletes the expense id
- **THEN** the response is 404 and nothing changes
