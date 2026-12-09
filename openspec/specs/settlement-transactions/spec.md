# settlement-transactions Specification

## Purpose
Defines how approving a settlement request creates the linked debtor expense and creditor income transactions atomically, and how those transactions are previewed, protected and kept consistent.

## Requirements

### Requirement: Approving a settlement request creates both Transactions atomically
Approving a pending settlement request SHALL, in one database transaction, update the debt's `paidAmount` and status, create exactly one expense Transaction owned by the debtor and exactly one income Transaction owned by the creditor, create the paired `settlement_payment` relations, link both ids on the request, send the debtor notification and mark the shared expense settled when no participant is unpaid. Any failure SHALL roll back every one of these writes.

#### Scenario: Successful approval
- **WHEN** the creditor approves a pending request with valid accounts and categories
- **THEN** exactly one debtor expense and one creditor income exist, each owned by its own user, linked to each other and to the request, and `paidAmount`, status and the shared-expense status are consistent

#### Scenario: Failure rolls everything back
- **WHEN** any step of approval fails after the request was claimed
- **THEN** the request is still pending, `paidAmount` is unchanged, no Transaction, relation or notification was created

#### Scenario: Fully paid expense is settled in the same commit
- **WHEN** approval pays the last unpaid share
- **THEN** the shared expense is `settled` as of the same commit, with no intermediate state observable

### Requirement: Approval is duplicate-safe
Repeated, concurrent or retried approval of one request SHALL create at most one Transaction pair. A request that is already approved SHALL answer 409 with an already-approved message, not 404 and not a second pair.

#### Scenario: Concurrent approvals
- **WHEN** two approvals of the same request run at the same time
- **THEN** one succeeds, the other gets 409, and exactly two Transactions exist for the request

#### Scenario: Retry after success
- **WHEN** the creditor approves an already approved request
- **THEN** the response is 409 stating it was already approved and no data changes

#### Scenario: Concurrent approval and direct settle
- **WHEN** an approval and a direct settle of the same debt run at the same time
- **THEN** at most one applies, the other gets 409, and `paidAmount` never exceeds the share amount

### Requirement: Approval preview discloses each party's own side only
The API SHALL expose a read-only approval preview to the creditor of a pending request. It SHALL return the creditor's own income Transaction in full (amount, currency, account name, applied amount, category names, date rule), and for the debtor's expense only role, label, amount, currency and date rule. It SHALL NOT return the debtor's account, account amount, account currency or category. It SHALL list blockers attributed to `you` or `requester` without ids. The preview SHALL NOT write anything and SHALL use the same planning function as approval.

#### Scenario: Creditor preview
- **WHEN** the creditor requests the preview with a deposit account and category
- **THEN** the response contains the creditor's income details and only amount/currency/date for the debtor's expense

#### Scenario: Counterparty privacy
- **WHEN** the preview is requested for a request whose debtor uses a cross-currency account
- **THEN** no field of the response reveals that account, its currency or its amount

#### Scenario: Not the creditor
- **WHEN** the debtor or a stranger requests the preview
- **THEN** the response is 404

#### Scenario: Preview matches approval
- **WHEN** the preview reports no blockers and nothing changes
- **THEN** approving with the same input succeeds and creates the Transactions the preview described

### Requirement: Approval validates both sides and explains failures
Approval SHALL validate, before committing, that the debtor's stored account and category and the creditor's chosen account, category and offset category exist, are active and belong to the respective user (or the group). Failures SHALL name the side, tell the user what to do, and contain no ids or other-party data.

#### Scenario: Debtor account archived
- **WHEN** the debtor's stored account was archived after the request
- **THEN** approval answers 400 telling the creditor the requester's account is unavailable and to reject and ask for a new request, and nothing changes

#### Scenario: Debtor category archived
- **WHEN** the debtor's stored category was archived after the request
- **THEN** approval fails the same way and creates nothing

### Requirement: Settlement payloads do not expose the counterparty's ledger references
Settlement request data returned to a user SHALL include only that user's own account, category and transaction references and amounts, and SHALL omit the counterparty's.

#### Scenario: Creditor views a pending request
- **WHEN** the creditor lists debts
- **THEN** the request carries no debtor account id, debtor account amount or debtor category id

### Requirement: Batch approval reports each outcome
Batch approval SHALL treat each entry as its own atomic approval, continue after a failed entry, and return a per-entry status with an error message for failures.

#### Scenario: One bad entry
- **WHEN** a batch contains one request whose debtor account is archived and two valid requests
- **THEN** the two valid requests are approved, the invalid one is reported failed with its message, and the response identifies each

### Requirement: Settlement history never moves money by itself
Settlement requests, `paidAmount` and settlement deletion SHALL NOT change any account balance. Direct settlement SHALL continue to create no Transactions and to notify the debtor to register the payment.

#### Scenario: Direct settle
- **WHEN** a creditor settles a debt directly
- **THEN** no Transaction is created for either user and the debtor receives `settlement_payment_registration_needed`

### Requirement: Direct settlement tells the user to record the transaction
The direct-settlement notification to the debtor SHALL state that no transaction was created automatically and that account balances did not change, and ask the user to record the payment in their own ledger.

#### Scenario: Notification text
- **WHEN** a creditor settles a debt directly
- **THEN** the debtor's `settlement_payment_registration_needed` notification says no transaction was created and balances did not change

### Requirement: Surfaces share one approval behavior
Web, REST and `/v1` approval SHALL call the same service and return the same validation outcomes for the same input.

#### Scenario: Parity
- **WHEN** the same invalid approval is sent through REST and `/v1`
- **THEN** both return the same status and message

### Requirement: Direct settlement and approval are isolated against concurrent writers
Direct settlement and settlement approval SHALL each run in one Serializable transaction, including the shared expense's `settled` status update. A serialization failure or deadlock SHALL be retried automatically (up to 3 attempts) before it surfaces, for callers that re-read everything they validate inside the transaction; other callers SHALL answer the 409 immediately. When a concurrent approval, direct settlement, reversal approval or expense deletion wins the race, the loser SHALL answer `409` (or `404` when the debt no longer exists) (after the automatic retries are exhausted or the retried guard fails) asking the caller to retry, and SHALL leave no partial writes. After every race `paidAmount` SHALL equal the sum of applied settlements and the expense status SHALL be `settled` if and only if no participant is unpaid.

#### Scenario: Two concurrent direct settlements
- **WHEN** the creditor settles one debt twice concurrently
- **THEN** exactly one succeeds, the other gets 409, and one approved settlement exists

#### Scenario: Direct settlement races an approval
- **WHEN** the creditor settles a debt while approving a pending full-amount request for it
- **THEN** exactly one succeeds, the other gets 409, `paidAmount` equals the applied amount and the expense status is consistent

### Requirement: The web app offers bulk direct settlement to the creditor
The person debt detail SHALL show "They Owe Me" and "I Owe Them" as keyboard-accessible tabs (one table at a time, defaulting to "They Owe Me" when it has debts, each tab keeping its own selection and actions). In "They Owe Me" the viewer SHALL be able to select the debts they are owed that have an outstanding amount (per-row checkboxes and a "Select all" header checkbox over those rows only) and run "Settle Selected". After confirmation the web app SHALL call the direct-settlement endpoint once per selected debt, sequentially, refresh the debts, deselect the debts that settled, and report how many settled plus, for every failure, the debt title and the API's error message; failed debts SHALL stay selected, and a partial run SHALL NOT be presented as complete. Selection SHALL NOT be offered for the debtor or for a fully paid debt.

#### Scenario: Creditor settles several debts from the web
- **WHEN** the creditor opens a person's debt page, selects debts under "They Owe Me", activates "Settle Selected" and confirms
- **THEN** each debt is settled without creating a transaction and the page shows "N settled"

#### Scenario: One of the selected debts fails
- **WHEN** two debts are selected and the server rejects one with a 400
- **THEN** the page shows "1 settled, 1 failed" with the failed debt's title and the API message, and only the failed debt stays selected

#### Scenario: Debtor cannot select debts to settle
- **WHEN** the debtor views the same debt
- **THEN** its selection checkbox is disabled and "Settle Selected" stays disabled
