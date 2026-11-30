## ADDED Requirements

### Requirement: Approving a settlement states and previews the automatic Transactions
The approval form SHALL, before the creditor confirms, state that approving creates a real income Transaction in the creditor's ledger and a real expense Transaction in the debtor's ledger, show the creditor's own Transaction details, show only amount, currency and date rule for the debtor's expense, and show the debt's outstanding balance before and after. The confirm button SHALL be disabled while blockers exist or a submission is pending, and failures SHALL appear as visible, actionable messages. The settlement request form SHALL tell the debtor that approval will create an expense Transaction in the chosen account.

#### Scenario: Preview shown before confirming
- **WHEN** the creditor selects a deposit account and category on a pending request
- **THEN** the form shows the income Transaction to be created and the debtor's expense amount, and the confirm button reads "Approve and create transactions"

#### Scenario: Blocker disables confirm
- **WHEN** the preview reports a blocker
- **THEN** the message is shown and the confirm button is disabled

#### Scenario: Double click
- **WHEN** the creditor clicks confirm twice
- **THEN** one request is sent and one pair is created

#### Scenario: Already approved elsewhere
- **WHEN** the server answers 409 already approved
- **THEN** the form shows the message and the debts list refreshes

#### Scenario: Debtor disclosure
- **WHEN** the debtor opens the settlement request form
- **THEN** it states that approval will create an expense Transaction in the selected account
