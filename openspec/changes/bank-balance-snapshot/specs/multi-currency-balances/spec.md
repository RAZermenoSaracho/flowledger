## ADDED Requirements

### Requirement: Imported history does not change a dated bank balance

Confirming a provider link SHALL record `balanceAsOf` only from a balance the provider reported with a sync time. Imported transactions dated at or before it SHALL NOT change the account's current balance. An existing account's balance SHALL change only when the request confirms replacement, which SHALL clear other links' times; without it, an account holding imported rows or another dated link SHALL get no `balanceAsOf`. Each leg SHALL be judged by its own account's fetch time. Every change of `initialBalance`, including by editing or deleting such a transaction, SHALL be stored with before, after, reason and time in the same database transaction, and account reads SHALL report it and flag an account with a link without `balanceAsOf`.

#### Scenario: Import history
- **WHEN** an account linked with a balance of 1,000 imports older expenses of 50 and 30
- **THEN** the balance stays 1,000 and the opening balance becomes 1,080

#### Scenario: Link without confirming
- **WHEN** an account with 200 is linked to a bank reporting 700 without confirming replacement
- **THEN** the balance stays 200

#### Scenario: No read time
- **WHEN** the provider account has no sync time
- **THEN** `balanceAsOf` stays null and imports change the balance as before
