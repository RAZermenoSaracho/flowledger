## ADDED Requirements

### Requirement: Shared expenses count the net responsibility
Budgets and every net report figure SHALL deduct from a user's shared expense each other participant's share once it is accepted, in the expense's category, currency and date, and SHALL count the user's own accepted share of another person's expense on that expense's date, under the category they chose (Uncategorized when none). Pending, rejected and withdrawn shares SHALL NOT count either way. A manual participant's share is accepted by definition. Each share SHALL be converted from its own currency. Shared income SHALL mirror these rules on net income. No transaction SHALL be created or modified to do this.

#### Scenario: Progressive acceptance
- **WHEN** a 4000 expense has two proposed shares of 1000 and the participants accept one after the other
- **THEN** the payer's spent is 4000, then 3000, then 2000, and each participant who accepted spends 1000

#### Scenario: Currency edit
- **WHEN** a USD 200 expense with an accepted share of 50 is changed to MXN 3600
- **THEN** USD 50, converted, is deducted

### Requirement: Settlement money is marked and never counted
A record marked as a settlement SHALL count in no income or expense figure, gross or net, and SHALL remain in lists and account balances. Settlement approval SHALL mark both records. The mark SHALL NOT be cleared while a settlement request or settlement relation names the record; otherwise the owner of the record MAY set or clear it on an income or expense that is not shared. A marked record SHALL NOT be shared.

#### Scenario: Unshare, share again
- **WHEN** a settlement is reversed keeping its records, sharing is removed, added again and accepted
- **THEN** the payer's spent is the expense less the share, once

#### Scenario: Reversed and paid again
- **WHEN** a reversal keeps both records and the debt is paid again
- **THEN** neither person's income or expense totals change

#### Scenario: Payment recorded by hand
- **WHEN** a debt is settled directly and the debtor records the payment as a settlement
- **THEN** their spent is the share, once

### Requirement: The mark survives sharing changes
Removing sharing or deleting the shared expense or its transaction SHALL leave settlement records marked, so settlement money never becomes income or expense again.

#### Scenario: Unshare a paid expense
- **WHEN** the owner removes sharing from a partly paid expense
- **THEN** both payment records stay marked and count in no figure

### Requirement: Participants file their own share
A participant SHALL be able to file an accepted share under any active category they can use of the record's type (an expense category for a refund's share), and to change or clear it later. The choice SHALL be visible to that participant only.

#### Scenario: Another viewer
- **WHEN** the owner or another participant reads the shared expense, debts or the transaction
- **THEN** the participant's category is absent

### Requirement: Group category spending in the personal budget
The personal budget SHALL list the user's own net expense of the month in each Group category, without a limit.

#### Scenario: Former member
- **WHEN** a participant leaves the Group of a category they filed a share under
- **THEN** the amount stays, listed as "Former group" without current Group or category names

#### Scenario: Share filed under a Group category
- **WHEN** a participant files an accepted share under a Group category
- **THEN** their personal budget lists that category with the share's amount

