## MODIFIED Requirements

### Requirement: Disable sharing when safe

The owner SHALL be able to disable sharing (`sharedExpense: { enabled: false }`) at any time, including when participants have accepted, paid or settled, because unshare is the same operation as shared-expense delete. The transaction remains, shares, requests and payment history are removed, affected participants are notified, and no transaction of any user is changed. Status: default pending owner decision 1 in `shared-record-deletion`.

#### Scenario: Disable with no payments
- **WHEN** the owner disables sharing and saves with no payments or settlements
- **THEN** the shared expense and participants are removed, the transaction remains, and affected participants are notified

#### Scenario: Disable blocked
- **WHEN** any participant has a payment or a pending/approved settlement
- **THEN** the shared expense is still removed (the former 400 block no longer applies), all transactions remain, and participants are notified

### Requirement: Settlement-sensitive guards on every entry point

The server SHALL enforce these rules identically on `PUT /transactions/:id` and `PUT /shared-expenses/:id`, through one shared helper, each as a 400 with a field-addressable message:
- a share SHALL NOT drop below `paidAmount` plus pending settlement requests;
- a participant SHALL be removable only with `paidAmount = 0` and no pending request;
- an expense-to-income flip, and switching to `transfer`, SHALL be rejected when payments or pending requests exist;
- a fully paid share SHALL be locked;
- the sum of shares SHALL NOT exceed the transaction amount.

`DELETE /transactions/:id` SHALL NOT be refused because of payments or settlements; see the `financial-record-independence` capability. `DELETE /shared-expenses/:id` and owner unshare SHALL NOT be refused because of accepted or paid shares or settlements; owner participant removal keeps its guard.

#### Scenario: Lower share below paid
- **WHEN** a share is lowered below its `paidAmount` plus pending requests
- **THEN** the response is 400 on that participant's share field

#### Scenario: Remove a paid participant
- **WHEN** the owner removes a participant with `paidAmount > 0` or a pending request
- **THEN** the response is 400 and the participant remains

#### Scenario: Delete transaction with settlements
- **WHEN** `DELETE /transactions/:id` targets a transaction whose shared expense has a payment or pending/approved settlement
- **THEN** the response is 204, only the caller's transaction is removed, and the shares and settlements remain unchanged for the participants

#### Scenario: Delete shared expense with payments
- **WHEN** `DELETE /shared-expenses/:id` targets an expense with an accepted or paid share
- **THEN** the response is 2xx and the expense is deleted without changing any transaction

#### Scenario: Direction flip blocked
- **WHEN** the type changes between expense and income while a payment exists
- **THEN** the response is 400 and the type is unchanged

#### Scenario: Fully paid share locked
- **WHEN** an edit targets a fully paid participant's share
- **THEN** the response is 400

#### Scenario: Legacy PUT does not wipe payments
- **WHEN** `PUT /shared-expenses/:id` is called with participants after a participant has paid
- **THEN** that participant's `paidAmount` and settlement requests are preserved
