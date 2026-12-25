# Spec Delta

## ADDED Requirements

### Requirement: Details fields follow the entry order

The Details tab SHALL order its fields, in reading and keyboard order, as: Type, Name, Amount, Currency, account and destination fields with their converted amounts and fee, classification (card entry, category, group), date and time, then notes. Fields that do not apply SHALL stay absent.

#### Scenario: Expense
- **WHEN** a new expense is opened
- **THEN** Type is first, Currency follows Amount, and Notes is last

#### Scenario: Cross-currency transfer
- **WHEN** a transfer's currencies differ from an account's
- **THEN** each converted amount follows the account it belongs to
