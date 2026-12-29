## ADDED Requirements

### Requirement: Shares never stay behind in another currency
The system SHALL refuse a currency change of a shared transaction with a 400 addressed to `executionCurrency` unless the same update restates the participant shares or turns sharing off. Restated shares SHALL take the new currency and accepted or rejected ones SHALL be proposed again. A share with a payment or a pending or approved settlement request SHALL NOT change currency. No amount SHALL be converted.

#### Scenario: Currency only
- **WHEN** the owner changes only the currency of a shared transaction
- **THEN** the response is 400 on `executionCurrency` and nothing changes

#### Scenario: Restated shares
- **WHEN** the same update changes the currency and lists the shares
- **THEN** they are stored in the new currency and an accepted one is proposed again
