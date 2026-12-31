## MODIFIED Requirements

### Requirement: Holding kinds per account type

`kind` SHALL be one of `crypto`, `fiat` (shown as "Cash"), `stock`, `etf` or `other`.
- `crypto` accounts SHALL accept new holdings of kind `crypto` only.
- `investment` accounts SHALL accept all five kinds.
- A stablecoin such as USDT or USDC SHALL be a `crypto` holding, not cash.
- Cash in the account's own currency SHALL NOT be a holding: it is the account balance. A `fiat` holding whose code is the account currency SHALL be rejected with a 400 on `code`, and an account currency change that would produce one SHALL be rejected on `currency`.
- This SHALL be enforced in the holdings service, so the web API, `/v1` and MCP behave identically. A rejected kind SHALL return a 400 with a field error on `kind`.

**Account type change:**
- Changing an `investment` account to `crypto` SHALL be rejected while it holds any non-crypto holding.
- Changing `crypto` to `investment` SHALL always be allowed.

**Incompatible stored holdings:** a holding already stored in a `crypto` account with a non-crypto kind SHALL be kept, valued and counted, and returned normally.
- Updating it SHALL be rejected with the message "This asset type is not allowed in a crypto account; remove it or change the account type to Investment".
- Removing it SHALL be allowed.
- It SHALL never be deleted or converted automatically.

#### Scenario: Stock in a crypto account
- **WHEN** a change set creates a `stock` holding in a `crypto` account, through any surface
- **THEN** it is rejected with a 400 and a field error on `kind`, and nothing changes

#### Scenario: Stablecoin
- **WHEN** a user adds USDT to a `crypto` account
- **THEN** it is accepted as a `crypto` holding

#### Scenario: Investment accepts every kind
- **WHEN** a user adds crypto, other-currency cash, stock, ETF and other holdings to an `investment` account
- **THEN** all five are accepted

#### Scenario: Investment to crypto with cash
- **WHEN** a user changes an `investment` account holding a `fiat` holding to `crypto`
- **THEN** the update is rejected and nothing changes

#### Scenario: Incompatible holding kept
- **WHEN** a `crypto` account already stores a `fiat` holding and the user edits its quantity
- **THEN** the update is rejected with the incompatible-type message, while the holding stays valued, and removing it succeeds

#### Scenario: Cash of the new currency removed with the change
- **WHEN** one account update changes the currency and removes the cash holding of that currency
- **THEN** both are saved, or neither is

#### Scenario: Stored own-currency cash
- **WHEN** an account still stores a cash holding in its own currency
- **THEN** reads succeed and count it apart from the balance, and only removing it is allowed

#### Scenario: Own-currency cash
- **WHEN** a user adds MXN cash to an MXN investment account
- **THEN** it is rejected on `code` and the account value does not change

### Requirement: Aggregate account value

An investment or crypto account SHALL be valued as its cash plus its holdings, and the API SHALL return `holdingsValuation` in the account currency, even with no holdings:
- `cash`: the account balance, computed exactly as for a bank account;
- `value`: `cash` plus the sum of the non-missing holding values;
- `status`: `complete`, `partial` when any holding is missing, or `empty` when the account has no holdings;
- `missingCount` and `holdingCount`;
- the missing holdings, which are also named in the holdings list.

**Rounding:**
- Cash and each holding's value SHALL be summed exactly, and the aggregate rounded once, to the account currency's minor units.
- A per-holding value SHALL be rounded only for its own display.

**Cash:**
- Every recorded movement on the account SHALL change `cash` as it would a bank balance. No transaction SHALL create or change a holding.
- `cash` MAY be negative and SHALL be shown as is.

**Other accounts:**
- `GET /accounts` SHALL return `holdingsValuation` as non-null for every `investment` and `crypto` account, and `null` for every other type.
- Bank, cash and credit-card accounts SHALL behave exactly as before.

#### Scenario: Cash plus crypto
- **WHEN** an `investment` account has opening balance 100, a 150 USD transfer in and 0.01 BTC valued at 60000 USD each
- **THEN** `cash` is 250 and `value` is 850 USD with status `complete`

#### Scenario: Empty account
- **WHEN** an `investment` account has no holdings and a balance of 1000
- **THEN** `value` and `cash` are 1000, with status `empty` and holdingCount 0

#### Scenario: Deleted transfer
- **WHEN** a transfer into the account is deleted
- **THEN** `cash` and `value` drop by its amount

#### Scenario: Partial aggregate
- **WHEN** an account has cash 50, one holding valued at 100 and one missing holding
- **THEN** the value is 150 with status `partial`, and the missing holding is named with its reason

#### Scenario: Rounding only at the boundary
- **WHEN** an account has no cash and three holdings convert to 0.333..., 0.333... and 0.333... USD
- **THEN** the aggregate is 1.00 USD, not 0.99

#### Scenario: Other account types unchanged
- **WHEN** a `checking`, `cash` or `credit_card` account is listed
- **THEN** `holdingsValuation` is `null`, and its balance and every existing field behave exactly as before
