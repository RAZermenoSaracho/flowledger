## MODIFIED Requirements

### Requirement: Deleting an account keeps its applied amounts

Deleting an account SHALL store its currency as `deletedAccountCurrency` on the income and expense rows of the account and, for a credit card, on the transfers into it, which SHALL also be marked `fromDeletedCard`, in the same database transaction and without changing the `updatedAt` of a settlement row. Report figures SHALL count the same applied amounts and card credits before and after the deletion. Editing such income or expense without assigning an account SHALL keep its stored applied amount, also when its currency is changed and the amount is not; a changed amount SHALL drop it. Rows of accounts deleted earlier SHALL NOT be backfilled; when one holds an applied amount that differs from its amount and was entered in another currency than the figure, the response (reports and their category records, personal and group category budgets and the group summary) SHALL disclose `deleted_account_currency_unknown`.

#### Scenario: Foreign charge on a deleted account
- **WHEN** an account with a 100 USD expense applied as 1,700 MXN is deleted
- **THEN** MXN reports still show 1,700

#### Scenario: Payment into a deleted card
- **WHEN** a card that received a transfer applied as 1,705 MXN is deleted
- **THEN** card credits still show 1,705

#### Scenario: Account deleted before the currency was stored
- **WHEN** a report includes such a row
- **THEN** its disclosures include `deleted_account_currency_unknown`
