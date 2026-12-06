## ADDED Requirements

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
