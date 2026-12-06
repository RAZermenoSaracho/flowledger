## ADDED Requirements

### Requirement: Direct settlement and approval are isolated against concurrent writers
Direct settlement and settlement approval SHALL each run in one Serializable transaction, including the shared expense's `settled` status update. A serialization failure or deadlock SHALL be retried automatically (up to 3 attempts) before it surfaces, for callers that re-read everything they validate inside the transaction; other callers SHALL answer the 409 immediately. When a concurrent approval, direct settlement, reversal approval or expense deletion wins the race, the loser SHALL answer `409` (or `404` when the debt no longer exists) (after the automatic retries are exhausted or the retried guard fails) asking the caller to retry, and SHALL leave no partial writes. After every race `paidAmount` SHALL equal the sum of applied settlements and the expense status SHALL be `settled` if and only if no participant is unpaid.

#### Scenario: Two concurrent direct settlements
- **WHEN** the creditor settles one debt twice concurrently
- **THEN** exactly one succeeds, the other gets 409, and one approved settlement exists

#### Scenario: Direct settlement races an approval
- **WHEN** the creditor settles a debt while approving a pending full-amount request for it
- **THEN** exactly one succeeds, the other gets 409, `paidAmount` equals the applied amount and the expense status is consistent

### Requirement: The web app offers direct settlement to the creditor
The person debt detail SHALL show a "Settle directly" action on each debt the viewer is owed and that has an outstanding amount. It SHALL ask for confirmation, call the direct-settlement endpoint, refresh the debts and report success or the API's error message. It SHALL NOT appear for the debtor or for a fully paid debt.

#### Scenario: Creditor settles directly from the web
- **WHEN** the creditor opens a person's debt page, activates "Settle directly" on a debt and confirms
- **THEN** the debt is settled without creating a transaction and the page shows a confirmation

#### Scenario: Debtor does not see the action
- **WHEN** the debtor views the same debt
- **THEN** no "Settle directly" action is shown
