## ADDED Requirements

### Requirement: Card credits survive card deletion

Deleting a credit card SHALL NOT turn its income into earned income. Each income row of the card SHALL be marked `fromDeletedCard` without changing the `updatedAt` of a settlement row, and every income total SHALL exclude income that has no account and has the mark or a `creditCardKind`. Editing such a row SHALL keep its kind while it has no account; assigning an account SHALL clear the mark. Clients SHALL NOT set the mark. Account balances and other users' records SHALL NOT change.

#### Scenario: Delete a card with credits
- **WHEN** a card with 300 `payment` income and 70 unclassified income is deleted
- **THEN** income in the summary, category, cashflow, savings rate and transaction summary is unchanged

#### Scenario: Former card
- **WHEN** an account that stopped being a credit card is deleted
- **THEN** its income is still counted as income

## MODIFIED Requirements

### Requirement: Card entry classification

A transaction MAY carry `creditCardKind`. The allowed values depend on the transaction:

| Value | Allowed on | Meaning |
|---|---|---|
| `payment` | income on a `credit_card` account | an external payment from money FlowLedger doesn't track |
| `refund` | income on a `credit_card` account | a merchant refund; it requires `expenseOffsetCategoryId` (the refunded category) |
| `cashback` | income on a `credit_card` account | a reward credit |
| `interest` | expense on a `credit_card` account | a confirmed interest charge |
| none | any transaction | ordinary entry; on card income it means "other credit" |

A transfer into a card is always a repayment and SHALL NOT carry a value. Any other combination, or a `refund` without `expenseOffsetCategoryId`, SHALL return 400 naming the field. The field SHALL be accepted on create and update through the web API, `/v1` and MCP, and SHALL be cleared when the transaction no longer qualifies, except on income unlinked by deleting its card, which keeps it (see "Card credits survive card deletion").

The classification is informational. It SHALL NOT change any balance, billing figure or debt effect; all card income reduces debt equally.

#### Scenario: Classified credits
- **WHEN** card income of 3000 `payment`, 400 `refund` (offset Groceries), 50 `cashback` and 20 unclassified are recorded
- **THEN** debt falls by 3470 in total, and each appears under its own label

#### Scenario: Refund without a refunded category
- **WHEN** card income classified `refund` is sent without `expenseOffsetCategoryId`
- **THEN** the response is 400 naming `expenseOffsetCategoryId`

#### Scenario: Invalid classification
- **WHEN** `creditCardKind: "payment"` is sent on an expense, on income into a `checking` account, or on a transfer
- **THEN** the response is 400 naming `creditCardKind`
