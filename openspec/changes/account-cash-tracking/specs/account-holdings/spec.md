## ADDED Requirements

### Requirement: Optional cash tracking from a start date
An `investment` or `crypto` account SHALL have an optional start date, `cashTrackingFrom`, `null` by default. It SHALL be settable and clearable through `PUT /accounts/:id` on the web API, `/v1` and MCP with the same validation and ownership. Turning it on SHALL require a `fiat` holding in the account currency and SHALL be rejected with a field error otherwise, and for every other account type.

While it is set, that holding's `quantity` SHALL be the stored opening cash plus the effect on the account of the user's transactions dated on or after the start, computed when read with the same per-row rule as account balances. No transaction write SHALL change a stored holding, and no transaction SHALL be generated. The read SHALL also return `openingQuantity`. Without the setting, every figure SHALL be what it was before this change.

#### Scenario: Deposits and withdrawals from the start
- **WHEN** a USD account with 1000 cash tracks from 2027-01-01 and has a 500 transfer in dated 2026-12-20, a 300 transfer in dated 2027-01-05 and a 20 expense dated 2027-01-10
- **THEN** its cash is 1280 with `openingQuantity` 1000

#### Scenario: Edit, delete and back-date
- **WHEN** that 300 transfer is changed to 200, the cash is 1180; then deleted, it is 980; then a 50 transfer dated 2026-12-31 is added, it stays 980

#### Scenario: Not tracked
- **WHEN** a transfer is recorded into an account without `cashTrackingFrom`
- **THEN** its holdings are unchanged

### Requirement: Typing the cash and changing the setting
A holdings write of the tracked holding's `quantity` SHALL mean the cash now: the stored opening cash becomes that value minus the counted movements. Changing the start date SHALL keep the stored opening cash. Clearing it SHALL store the cash shown at that moment. Each of these and turning tracking on SHALL append the opening cash before and after to the account's opening-balance history, in the same database transaction.

#### Scenario: Cash typed by hand
- **WHEN** the cash shows 1280 and the user saves 1250
- **THEN** it shows 1250, the opening cash is 970, and saving 1250 again changes nothing

#### Scenario: Moving the start date
- **WHEN** the start moves from 2027-01-01 to 2026-12-01 with opening cash 1000 and the three rows above
- **THEN** the cash is 1780

#### Scenario: Switching off
- **WHEN** tracking is cleared while the cash shows 1280
- **THEN** the holding stores 1280 and later transactions do not move it

### Requirement: Tracked cash is counted once and stays usable
Holdings value, net worth, asset allocation and savings goals SHALL use the computed quantity and SHALL NOT also add the account's ledger balance. While tracking is on, removing the tracked holding, changing the account currency and changing to a type without holdings SHALL be rejected with a message to turn tracking off first. A cash figure below zero SHALL be shown and counted as it is.

#### Scenario: Transfer between own accounts
- **WHEN** 300 moves from a bank account with 5000 into a tracked account with 1000 cash
- **THEN** the bank shows 4700, the cash 1300 and net worth is unchanged
