## ADDED Requirements

### Requirement: Reports count the applied amount in the account's currency

A report figure in a currency SHALL count a transaction applied to an account held in that currency at its stored applied amount (`accountAmount`, or `destinationAmount` for a transfer into a card), without conversion. Other transactions SHALL be converted from their execution currency at the current rate. The original amount and currency SHALL stay unchanged.

#### Scenario: Foreign purchase on a card
- **WHEN** a USD 100 expense charged 1700 MXN to an MXN card is reported in MXN while the rate is 18.5
- **THEN** expenses, the category total, cashflow and budgets count 1700

#### Scenario: Payment into a card
- **WHEN** a USD 100 transfer pays 1700 MXN into an MXN card
- **THEN** the card credits in an MXN report are 1700

#### Scenario: Another report currency
- **WHEN** the same purchase is reported in EUR
- **THEN** USD 100 is converted at the current rate
