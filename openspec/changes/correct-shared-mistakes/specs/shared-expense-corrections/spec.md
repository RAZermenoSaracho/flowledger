## ADDED Requirements

### Requirement: A correction changes the share and never a payment
The owner SHALL be able to lower, remove or cancel any share without anyone's approval. No correction SHALL change `paidAmount`, a settlement request or another user's transaction. When `paidAmount` exceeds the share, whoever was paid SHALL owe the excess back. Affected app users SHALL be notified with their own amounts only.

#### Scenario: Paid share cancelled
- **WHEN** the owner cancels a share of 1000 on which 1000 was paid
- **THEN** the owner owes the participant 1000 and both users' settlement records and balances are unchanged

#### Scenario: Partly paid share lowered
- **WHEN** a share of 1000 with 400 paid is lowered to 500
- **THEN** the participant owes 100

#### Scenario: Income-origin floor
- **WHEN** an income-origin share with payments or pending requests is lowered below their sum
- **THEN** the response is 400, and cancelling the expense lowers that share to the sum

### Requirement: A manual participant's paid amount is correctable
The owner SHALL be able to set a manual participant's `paidAmount`, keeping the change in the history and creating, changing or deleting no transaction. A client `paidAmount` for an app user SHALL still be ignored.

#### Scenario: Mistaken direct settle
- **WHEN** the owner sets a manual participant's paid amount of 1000 back to 0
- **THEN** 1000 is owed again and the history shows the change

### Requirement: A share keeps the original expense date
Personal reports, budgets and reconciliation SHALL date a share by the original transaction's current date while it exists, and by the date stored when it was removed afterwards. A date SHALL never be fabricated: when unknown it SHALL be shown as unknown, and the amounts left out of dated figures SHALL be disclosed.

#### Scenario: Record removed
- **WHEN** a March expense's date was corrected to April and the transaction is then removed keeping the shares
- **THEN** each accepted share counts in April in reports and budgets

#### Scenario: Unknown date
- **WHEN** a shared expense was detached before the date was stored
- **THEN** dated figures are marked partial with the amount left out, and no date is shown for it

### Requirement: Excess money returns through the settlement flow
The person owing money back SHALL be able to request settlement as any debtor does, and the person owed SHALL be able to record it as already returned or kept. Settlement money SHALL never count as income or expense, and a return SHALL take no expense offset category.

#### Scenario: Approved return
- **WHEN** the participant approves the owner's return of 1000
- **THEN** `paidAmount` drops by 1000 and neither record counts as income or expense

#### Scenario: Keep it
- **WHEN** the person owed chooses to keep the money
- **THEN** an approved settlement with no transactions records it with that note and nothing is owed

#### Scenario: Reversing a return
- **WHEN** an approved return is reversed
- **THEN** `paidAmount` rises again by its amount

### Requirement: Pending payment requests survive a correction
A pending request SHALL stay approvable after its share is lowered or cancelled, up to the amount previously accepted minus what is paid; the excess SHALL be owed back.

#### Scenario: Approve after cancel
- **WHEN** a pending request of 600 is approved after its unpaid share was cancelled
- **THEN** 600 is owed back

### Requirement: Consequential changes require confirmation
A DELETE or PATCH that withdraws an invitation, or changes what another person owes or is owed, SHALL answer 409 `confirmation_required` with the consequences and a hash, on REST, `/v1` and MCP, and change nothing. It SHALL apply only when resent with the hash of the current consequences. Other changes SHALL behave as before.

#### Scenario: State moved
- **WHEN** a payment is approved between the 409 and the confirmed resend
- **THEN** the response is a new 409 with new consequences and nothing changes

#### Scenario: Plain record
- **WHEN** an unshared transaction is deleted
- **THEN** it is deleted on the first request

### Requirement: Cancelled shares stay explainable
Accepted or paid shares that are lowered or cancelled SHALL keep their row, payments and a correction history visible to those involved. A zero share SHALL read as cancelled, never as paid or settled. Debts change immediately; net expense figures SHALL change in the month of the original expense.

#### Scenario: Ten participants, expense deleted
- **WHEN** an expense of 11000 with shares of 1000 (two proposed, one rejected, three accepted unpaid, one paid 400, two paid by request, one settled directly) is deleted cancelling shares
- **THEN** the owner is owed 0 (was 3600), owes back 3400, the owner's net is 0 (was 4000), the group total is 0 (was 11000), the owner's account moves from -8600 to 2400 and no other account moves

#### Scenario: Ten participants, corrected to 5500
- **WHEN** the same expense is corrected to 5500 with shares of 500
- **THEN** the owner is owed 1600, owes back 1500, the owner's net is 2000, the group total is 5500, the owner's account is -3100 and the two proposed and one rejected participants are asked to accept 500
