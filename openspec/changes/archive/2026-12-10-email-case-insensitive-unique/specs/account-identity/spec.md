## ADDED Requirements

### Requirement: Email is normalized and unique regardless of letter case

Every surface that accepts an account email (register, login, profile, email change, on REST, `/v1` and MCP) SHALL trim and lowercase it before use. The database SHALL reject a second account whose email differs from an existing one only by letter case, so concurrent requests cannot create both. A rejected duplicate SHALL return 409, and login SHALL match regardless of the casing typed.

#### Scenario: Concurrent case-variant registration
- **WHEN** `Test@Example.com` and `test@example.com` are registered at the same time
- **THEN** exactly one account is created and the other request returns 409

#### Scenario: Login in any casing
- **WHEN** a user signs in with their email in a different letter case
- **THEN** sign-in succeeds

#### Scenario: Email change to a case variant
- **WHEN** a user changes their email to a case variant of another account's email
- **THEN** the change is rejected with 409
