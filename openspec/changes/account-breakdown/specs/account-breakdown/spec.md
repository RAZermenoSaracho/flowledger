## ADDED Requirements

### Requirement: An account balance is reconcilable

The system SHALL explain any account balance in the account's currency with the opening balance and its recorded changes and lines of the account's transactions, computed like the balance itself, so that they add up to it. A fee SHALL NOT be counted a second time.

#### Scenario: A transfer with a fee, a settlement and a foreign purchase
- **WHEN** the user opens the calculation of a bank account
- **THEN** each appears once, with the amount applied to the account, and the lines add up to the balance

#### Scenario: A record has no account amount
- **WHEN** a record on the account has no applied amount
- **THEN** its amount is unknown, never zero, and the line and the total say how many records are not counted

### Requirement: An investment account value is reconcilable

The system SHALL show the cash balance and one line per holding with quantity, price, price date, rate and value, adding up to the account value. A missing price or rate SHALL be disclosed, never counted as zero.

#### Scenario: A holding has no price
- **WHEN** a linked security has no stored quote
- **THEN** its value is unknown with the reason and the total is marked partial

### Requirement: Breakdowns are private

The system SHALL answer not found for another user's account.

#### Scenario: A stranger asks
- **WHEN** another user requests the breakdown
- **THEN** the account is not found
