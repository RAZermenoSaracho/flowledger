## ADDED Requirements

### Requirement: Stored trades move cash and are not income or expense

The system SHALL apply a stored `buy`, `sell`, `swap` or `asset_transfer` to the balance of its account by its recorded `accountAmount` (in for `sell`, out for the others, nothing when absent) and SHALL NOT count it as income or expense, require a category for it, or treat an unknown type as any known one.

#### Scenario: A buy on a broker account

- **WHEN** an account with 1000 of cash holds a stored buy with an account amount of 401
- **THEN** its cash is 599, its breakdown shows -401 on the trades line, and income and expense totals are unchanged

#### Scenario: A swap without a cash fee

- **WHEN** a stored swap has no account amount
- **THEN** no cash moves and the balance is not reported as partial

### Requirement: Nothing writes trades yet

The system SHALL refuse to create, edit, delete or share a trade on web, `/v1` and MCP, with a message saying trades cannot be changed yet, and SHALL show a stored trade read-only.

#### Scenario: Creating a trade

- **WHEN** a client with write access sends a transaction of type `buy`
- **THEN** it is rejected and nothing is stored

#### Scenario: Opening a trade in the web app

- **WHEN** the owner opens a stored trade
- **THEN** its details and cash movement are shown with no edit, delete or sharing controls
