## MODIFIED Requirements

### Requirement: Holding kinds per account type

`kind` SHALL be one of `crypto`, `fiat` (shown as "Cash"), `stock`, `etf` or `other`.
- `crypto` accounts SHALL accept new holdings of kind `crypto` and `fiat`.
- `investment` accounts SHALL accept `fiat`, `stock`, `etf` and `other`, and `crypto` only when the account's `acceptsCrypto` is `true`.
- A stablecoin such as USDT or USDC SHALL be a `crypto` holding, not cash.
- One shared function SHALL decide the accepted kinds, and the API services and web pickers SHALL use it. A rejected kind SHALL return a 400 with a field error on `kind`, identically for the web API, `/v1` and MCP.

**Account changes:**
- A change of `type` or `acceptsCrypto` SHALL be rejected, with a 400 and a field error on the changed field, when the account holds a kind that it accepts now and would not accept afterwards. A change to a type without holdings SHALL stay rejected while any holding exists.
- A change from `crypto` to `investment` SHALL set `acceptsCrypto` to `true` unless the request sends `false`.

**Incompatible stored holdings:** a holding already stored with a kind its account does not accept SHALL be kept, valued and counted, and returned normally.
- Updating it SHALL be rejected with a message saying the account does not accept that asset type and what to change.
- Removing it SHALL be allowed.
- It SHALL never be deleted or converted automatically.

#### Scenario: Stock in a crypto account
- **WHEN** a change set creates a `stock` holding in a `crypto` account, through any surface
- **THEN** it is rejected with a 400 and a field error on `kind`, and nothing changes

#### Scenario: Cash in a crypto account
- **WHEN** a user adds a USD `fiat` holding to a `crypto` account
- **THEN** it is accepted, valued at par and counted

#### Scenario: Crypto in a stock-only account
- **WHEN** a change set creates a BTC holding in an `investment` account whose `acceptsCrypto` is `false`
- **THEN** it is rejected with a 400 and a field error on `kind`, and nothing changes

#### Scenario: Stablecoin
- **WHEN** a user adds USDT to a `crypto` account
- **THEN** it is accepted as a `crypto` holding

#### Scenario: Investment accepts every kind
- **WHEN** a user adds crypto, cash, stock, ETF and other holdings to an `investment` account with `acceptsCrypto` `true`
- **THEN** all five are accepted

#### Scenario: Turning crypto off while held
- **WHEN** `acceptsCrypto` is set to `false` on an `investment` account holding BTC
- **THEN** the update is rejected and nothing changes

#### Scenario: Investment to crypto with a stock
- **WHEN** a user changes an `investment` account holding a stock to `crypto`
- **THEN** the update is rejected and nothing changes

#### Scenario: Investment to crypto with cash
- **WHEN** a user changes an `investment` account holding only cash and crypto to `crypto`
- **THEN** the update succeeds and `acceptsCrypto` is `false`

#### Scenario: Crypto to investment
- **WHEN** a user changes a `crypto` account holding BTC to `investment` without sending `acceptsCrypto`
- **THEN** the update succeeds and `acceptsCrypto` is `true`

#### Scenario: Incompatible holding kept
- **WHEN** a holding of a kind its account does not accept has its quantity edited
- **THEN** the update is rejected, the holding stays valued, and removing it succeeds

### Requirement: Type changes and holdings edits are serialized

A change of account `type` or `acceptsCrypto` and a holdings edit on the same account SHALL run in Serializable transactions, so a concurrent pair can never leave holdings that the resulting account does not accept. A serialization failure that survives the holdings edit's retries, or that hits the account change, SHALL answer 409 asking the caller to retry.

#### Scenario: Concurrent type change and holdings add
- **WHEN** a type change to `savings` and a holdings add run at the same moment on an `investment` account
- **THEN** at most one of them commits, and the account never ends as `savings` with holdings

#### Scenario: Concurrent untick and crypto add
- **WHEN** `acceptsCrypto` is turned off while a BTC holding is being added
- **THEN** at most one of them commits

## ADDED Requirements

### Requirement: Accounts state whether they accept crypto

Every account SHALL have a boolean `acceptsCrypto`, returned by account reads and accepted by account create and update on the web API, `/v1` and MCP. It SHALL default to `false`. `true` SHALL be rejected with a 400 unless the resulting type is `investment`, and leaving `investment` SHALL reset it to `false`. Introducing it SHALL set it to `true` only for `investment` accounts that hold crypto, and SHALL change no holding, value, balance or net worth figure.

#### Scenario: Existing accounts
- **WHEN** the setting is introduced to a user with one `investment` account holding BTC and another holding only stocks
- **THEN** the first has `acceptsCrypto` `true`, the second `false`, and every value is unchanged

#### Scenario: Setting on another type
- **WHEN** `acceptsCrypto` `true` is sent for a `checking` account
- **THEN** the request is rejected and nothing is stored

### Requirement: Manual price history

Every write of a holding's manual unit price, price currency or valuation date SHALL also store that price, currency and date in the holding's price history, atomically with the holding. Introducing the history SHALL record each manual price present at that moment. Clearing a price and editing only a quantity SHALL add nothing. History SHALL be deleted only with its holding, and SHALL not affect valuation.

#### Scenario: Price replaced
- **WHEN** a manual price of 100 is later replaced by 120
- **THEN** both are in the history and the holding is valued at 120

#### Scenario: Failed change set
- **WHEN** a change set that sets a price is rejected
- **THEN** no history is added
