## ADDED Requirements

### Requirement: Type changes and holdings edits are serialized

An account type change and a holdings edit on the same account SHALL run in Serializable transactions, so a concurrent pair can never leave holdings on an account type that cannot hold them, or non-crypto holdings on a crypto account. A serialization failure that survives the holdings edit's retries, or that hits the type change, SHALL answer 409 asking the caller to retry.

#### Scenario: Concurrent type change and holdings add
- **WHEN** a type change to `savings` and a holdings add run at the same moment on an `investment` account
- **THEN** at most one of them commits, and the account never ends as `savings` with holdings
