## ADDED Requirements

### Requirement: A creditor can undo their own direct settlement alone
When the creditor who recorded a direct settlement requests its reversal and no money is owed back to the debtor (which the reversal would reduce), it SHALL be applied at once, recorded as an approved reversal, and the debtor SHALL be notified. No transaction SHALL be created, changed or deleted. Every other reversal SHALL keep the two-party workflow.

#### Scenario: Undo
- **WHEN** the creditor reverses their direct settlement
- **THEN** the amount is owed again, the history shows both entries and the debtor is notified

#### Scenario: Debtor asks
- **WHEN** the debtor requests reversal of a direct settlement
- **THEN** it waits for the creditor's approval

#### Scenario: Money owed back to the debtor
- **WHEN** 1000 was settled directly, the share was then cancelled and the creditor requests reversal
- **THEN** it waits for the debtor's approval and nothing changes before it
