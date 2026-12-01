## ADDED Requirements

### Requirement: Settlement history supports Hide and Request reversal

Each visible settlement row SHALL offer "Hide" to both parties with a confirmation stating that the settlement is removed from their history and the debt and transactions are unchanged, and "Request reversal" on applied approved rows. Reversed settlements SHALL show a "Reversed" badge and remain in history, with the attempt timeline (who, what, when). The request dialog SHALL state that nothing changes until the other person approves, show the caller's own settlement transaction and whether it can be removed, and offer a default-off checkbox to remove it. A pending reversal SHALL appear as a card in the counterparty's awaiting-approval view with Approve and Reject (own consent checkbox and own-transaction preview) and as a Cancel card for the requester. After approval the result SHALL state the caller's transaction outcome and, when kept, what to do. Server errors SHALL be shown.

#### Scenario: Hide copy
- **WHEN** a user hides a settlement
- **THEN** the dialog says the debt stays settled and nothing else changes, and afterwards the row is gone from that user's history only

#### Scenario: Pending reversal card
- **WHEN** the counterparty opens awaiting approval
- **THEN** the card names the person, amount and expense, and approving requires an explicit choice about their own transaction

#### Scenario: Reversed badge
- **WHEN** a reversal was approved
- **THEN** the row shows Reversed and both parties still see it unless they hid it afterwards

#### Scenario: Kept transaction guidance
- **WHEN** approval kept the caller's transaction
- **THEN** the result explains why and that they can delete or adjust it themselves
