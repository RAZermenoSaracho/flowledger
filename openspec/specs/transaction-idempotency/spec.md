# transaction-idempotency Specification

## Purpose
Makes transaction creation safe to retry or double-submit by means of an idempotency key.

## Requirements

### Requirement: Idempotent transaction creation
Transaction creation through `/transactions`, `/v1/transactions` and MCP SHALL accept an optional idempotency key scoped to the user, and SHALL create at most one transaction per user and key, enforced by the database.

#### Scenario: Retry
- **WHEN** the same create is sent twice with one key
- **THEN** one transaction exists and both responses carry it

#### Scenario: Concurrent duplicates
- **WHEN** two identical creates with one key arrive at the same time
- **THEN** one transaction exists and neither request fails

#### Scenario: Different payload
- **WHEN** a used key is sent with a different payload
- **THEN** the response is 409 and nothing is created

#### Scenario: Two users
- **WHEN** two users send the same key
- **THEN** each gets their own transaction

#### Scenario: Shared expense
- **WHEN** a create with a shared expense is replayed
- **THEN** there is one transaction, one shared expense and no second notification

#### Scenario: Failed create
- **WHEN** a create with a key is rejected
- **THEN** the key is not consumed and a corrected request with it succeeds

#### Scenario: Deleted transaction
- **WHEN** the transaction is deleted and the key is sent again
- **THEN** a new transaction is created

#### Scenario: No key
- **WHEN** no key is sent
- **THEN** behavior is unchanged
