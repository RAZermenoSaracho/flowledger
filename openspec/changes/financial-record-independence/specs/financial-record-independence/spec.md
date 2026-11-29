## ADDED Requirements

### Requirement: Deleting a transaction never changes another user's records

Deleting a transaction SHALL remove only the deleting user's transaction, own notifications and own-history rows. It SHALL NOT delete or modify any other user's transaction, shared expense, participant share, paid amount, settlement request, status, balance or report figure, and SHALL NOT be refused because of shares, payments or settlements. A linked shared expense SHALL be kept and detached (`transactionId` null) with the transaction's type, currency, date, group and category stored on it at detach time. The operation SHALL be atomic. Status: approved principles A, B, D.

#### Scenario: Original of a fully settled expense
- **WHEN** the owner deletes the original transaction of a share that was fully paid through an approved settlement
- **THEN** the response is 204, the shared expense, share, `paidAmount`, settlement request and both settlement transactions are unchanged, and the participant's debt figures are unchanged

#### Scenario: Accepted unpaid share
- **WHEN** the owner deletes the original transaction of an accepted, unpaid share
- **THEN** the share remains owed and both users see the shared expense with `originTransactionDeleted` true

#### Scenario: Pending request on a detached expense
- **WHEN** a settlement request is pending and the original transaction is deleted
- **THEN** the request remains pending and can still be approved, and approval creates the settlement transactions from the stored origin data

#### Scenario: Another user's transaction
- **WHEN** a participant deletes the owner's transaction id
- **THEN** the response is 404 and nothing changes

#### Scenario: Repeat delete
- **WHEN** the same delete is sent twice
- **THEN** the second response is 404 and nothing changes

#### Scenario: Atomic failure
- **WHEN** any write inside the delete fails
- **THEN** the transaction, shared expense, shares, requests, notifications and correction row are unchanged

#### Scenario: Notifications are user-scoped
- **WHEN** a user deletes a transaction
- **THEN** only notifications whose `userId` is that user are removed

### Requirement: Detached shared expenses keep their history

A shared expense whose original transaction was deleted SHALL stay visible to its owner and authorized participants with its amount, currency, dates, description, shares, accepted obligations, payment history and settlements, and SHALL show an "Original transaction deleted" indicator and no link to the missing transaction. Type, currency, date, group and category SHALL be read through one helper that uses the transaction while attached and the stored origin afterwards. The API SHALL expose `originTransactionDeleted` and a nullable `transaction`. The web SHALL NOT substitute a default currency. Status: approved principle B; proposed mechanism.

#### Scenario: Participant views a detached expense
- **WHEN** the owner deleted the original transaction of an accepted share
- **THEN** the participant sees the same direction, outstanding amount and currency and the indicator

#### Scenario: Deletion time and no dead link
- **WHEN** the original transaction of a shared expense is deleted
- **THEN** `SharedExpense.originTransactionDeletedAt` is set to the real deletion time in the same transaction as the detach, and every viewer who can see the expense receives it with `originTransactionDeleted`
- **AND** the Participants tab shows "Original transaction deleted" with that time instead of a link, and no web surface links to `/transactions/<null>`
- **AND** an expense detached before the column existed keeps `null` (no backfill) and shows the indicator without a date, never a fabricated one

#### Scenario: Direct-settle request is not marked
- **WHEN** an approved settlement was created by direct settle and has no transactions
- **THEN** no "Linked transaction deleted" indicator is shown

### Requirement: Deleting a settlement transaction never reverses the settlement

Deleting a transaction created by an approved settlement SHALL remove only the deleter's transaction and clear only that user's side of the request link and set `linkedTransactionDeletedAt` in the same transaction (direct-settle requests and rows created before this change keep it null). Request status, `paidAmount`, the share, and the other user's transaction, link and balances SHALL be unchanged, in either deletion order, and no debt SHALL be recreated. The API SHALL expose `debtorTransactionDeleted` and `creditorTransactionDeleted`, and the UI SHALL show "Linked transaction deleted". Reversal is a separate explicit operation (#197). Status: approved principle C.

#### Scenario: Debtor deletes first, creditor second
- **WHEN** the debtor deletes their settlement transaction and later the creditor deletes theirs
- **THEN** after each step the other side's transaction and all balances are unchanged, and finally the request is approved with both sides marked deleted and the share still paid

#### Scenario: Creditor first, debtor second
- **WHEN** the order is reversed
- **THEN** the final state is identical

#### Scenario: Unrelated user
- **WHEN** a user who is neither debtor nor creditor deletes the settlement transaction id
- **THEN** the response is 404

### Requirement: Group and group-category deletion never alters other members' records

Deleting a group or a group category SHALL be refused with 409 and the message "Other members have records in this group. Archive it instead." when any `Transaction`, `ProviderImportedTransaction`, `SharedExpense` (including `originGroupId` and `originCategoryId`) or `SettlementRequest` category reference owned by another user references the group or its categories. The check and the delete SHALL run in one database transaction, including the admin or ownership check. The caller's own references SHALL keep their current behavior. Personal categories SHALL be unchanged. Archive (existing `set_group_archived`, `set_category_archived` and REST equivalents) SHALL remain available on every surface and be the primary action. MCP SHALL NOT gain a group delete tool. Nothing SHALL cascade. Status: owner-approved (OD4).

#### Scenario: Group with another member's transactions
- **WHEN** an admin deletes a group in which another member has transactions
- **THEN** the response is 409, and the group, categories and every transaction are unchanged

#### Scenario: Group with only the caller's records
- **WHEN** the admin is the only user referencing the group
- **THEN** the group is deleted and the caller's references are cleared as before

#### Scenario: Group category with another member's transactions
- **WHEN** a group category referenced by another member's transactions is deleted through REST, `/v1` or MCP
- **THEN** the response is 409 and nothing changes

#### Scenario: Personal category
- **WHEN** a user deletes their own personal category
- **THEN** it is deleted and their transactions become uncategorized

#### Scenario: Archive
- **WHEN** an admin archives a group that other members use
- **THEN** it is archived and other members' records are unchanged

#### Scenario: Archived category stays on existing transactions
- **WHEN** a category (personal or group) is archived and a transaction already references it
- **THEN** the transaction's Category field, list row and related views still show its original name, and only users who could already see the transaction see it

#### Scenario: Archived category is not offered for new use
- **WHEN** a user creates a transaction or picks a different category on an existing one
- **THEN** archived categories are not selectable, but the transaction's current archived category stays selected until the user changes it

#### Scenario: Editing keeps the archived category
- **WHEN** a user edits other fields of a transaction whose category is archived
- **THEN** the save succeeds, the request does not carry `categoryId`, and the stored category is unchanged

### Requirement: Deleting a shared expense requires that no other user holds an accepted stake

`DELETE /shared-expenses/:id`, owner unshare and owner removal of a participant SHALL, atomically with its guard (Serializable transaction, P2034 mapped to 409), succeed only when every other participant's share is `proposed` or `rejected` with `paidAmount = 0` and no pending or approved settlement request; otherwise the response SHALL be 409 with an actionable message and nothing changes. A participant SHALL be able to reject only a `proposed` share. Participants of a deletable expense SHALL be notified. REST, `/v1` and MCP SHALL behave identically. Status: owner-approved (OD2).

#### Scenario: Only proposed and rejected shares
- **WHEN** the owner deletes an expense whose other shares are proposed or rejected
- **THEN** the response is 2xx, the expense and shares are deleted and participants are notified

#### Scenario: Accepted, partial or paid share
- **WHEN** the owner deletes an expense with any accepted, partially paid or fully paid share
- **THEN** the response is 409, nothing changes, and the message says accepted or paid shares must be reversed first

#### Scenario: Detached expense with proposed share stays actionable
- **WHEN** the origin transaction is deleted while a share is proposed
- **THEN** the participant can still accept or reject it

### Requirement: Settlement reversal is an explicit, auditable two-party action

Either party of an `approved` settlement request SHALL be able to request a reversal; nothing SHALL change until the counterparty approves. Approval SHALL, in one database transaction using compare-and-swap claims, mark the reversal `approved` with requester, approver and timestamps (the audit record), mark the request `reversed`, decrement the share's `paidAmount` by the settled amount using a compare-and-swap on the current `paidAmount`, recompute the share and expense statuses, and SHALL NOT create, edit or delete any transaction. The counterparty SHALL be able to reject while pending. Only one pending reversal SHALL exist per request. Unrelated users SHALL get 404, and the requester approving their own request SHALL get 404. REST, `/v1` and MCP SHALL expose the same operations. Status: design approved in principle (OD5); storage (separate table or request columns) and offsetting entries (default: no) are open Owner decisions and block implementation.

#### Scenario: Request changes nothing
- **WHEN** a party requests reversal of an approved settlement
- **THEN** a pending reversal exists, the counterparty is notified, and shares, requests, transactions and balances are unchanged

#### Scenario: Approval
- **WHEN** the counterparty approves
- **THEN** `paidAmount` and statuses are restored, the request is `reversed`, the audit row names both users, and no transaction changed

#### Scenario: Concurrent approvals
- **WHEN** two approvals race
- **THEN** exactly one succeeds and the other returns 409 with no partial write

#### Scenario: Delete never reverses
- **WHEN** a settlement or origin transaction is deleted
- **THEN** no reversal occurs

### Requirement: User-facing errors are actionable and id-free

Every expected refusal in these operations SHALL be a 400, 404 or 409 whose message explains what happened and what to do, SHALL contain no database ids, and SHALL NOT be a generic 500, identically on web, `/v1` and MCP.

#### Scenario: Refused operation
- **WHEN** an operation in this change is refused
- **THEN** the response has a 4xx status and a message without ids

### Requirement: Detached expenses never leak group data and cannot be edited from the missing transaction

The single origin read path SHALL return group and group-derived fields and group or category names only to users entitled to see them; a participant outside the group SHALL receive null. Edits of a detached expense that need transaction fields (type, amount, currency) SHALL return 409 with a clear message.

#### Scenario: Participant outside the group
- **WHEN** participant C is not a member of the origin group and views a detached expense
- **THEN** group fields and names are null and the amount, direction and currency are intact

#### Scenario: Edit detached expense
- **WHEN** the owner edits the type or amount of a detached expense
- **THEN** the response is 409 and nothing changes

### Requirement: Transaction delete confirmation states that shared records are preserved
The web delete confirmation for a transaction SHALL be titled "Delete transaction?", SHALL state that the transaction will be permanently deleted and that related shared expenses, participants, debts, and settlements will be preserved but may no longer have a link to the original transaction, and SHALL offer the actions "Cancel" and "Delete transaction". It SHALL NOT claim that shared records are removed.

#### Scenario: Delete from the list or the detail page
- **WHEN** the user chooses Delete on a transaction in the list or on its detail page
- **THEN** the confirmation dialog shows the title, message and the two actions above, Cancel deletes nothing, and "Delete transaction" deletes the transaction
