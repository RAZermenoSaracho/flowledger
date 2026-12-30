## ADDED Requirements

### Requirement: Shares never stay behind in another currency
The system SHALL refuse a currency change of a shared transaction with a 400 addressed to `executionCurrency` unless the same update restates the participant shares or turns sharing off. Restated shares SHALL take the new currency; every app user's share SHALL be proposed and its participant notified, and manual participants SHALL stay accepted. Once any share that is not cancelled has a payment or a pending, approved or reversed settlement request, a currency change SHALL be refused; a cancelled share keeps its currency. Moving a share an app user accepted SHALL first answer 409 `confirmation_required` with both currencies; a pending one needs no confirmation. A kept share SHALL record the move in its correction history with both amounts and both currencies. The web form SHALL NOT carry a typed share into another currency. No amount SHALL be converted.

#### Scenario: Currency only
- **WHEN** the owner changes only the currency of a shared transaction
- **THEN** the response is 400 on `executionCurrency` and nothing changes

#### Scenario: Restated shares
- **WHEN** the same update changes the currency and lists the shares
- **THEN** they are stored in the new currency and each app user is notified and asked to accept
