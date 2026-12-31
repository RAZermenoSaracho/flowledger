## MODIFIED Requirements

### Requirement: Holdings tab

**Header and totals:**
- For `investment` and `crypto` accounts the Form View header SHALL show the name, the type and "Total value", taken from `holdingsValuation`.
- When the status is `partial` it SHALL add a subtle "Partial - N holdings without a value" indication, and when `empty` a "No holdings yet" indication. There SHALL be no second total.
- The UI SHALL NOT show a "Net deposited" figure or the ledger balance for these account types, and SHALL NOT show a reminder to update a cash holding.
- The accounts list and any totals widget SHALL use `holdingsValuation.value` only for these account types. Other account types SHALL look exactly as before.

**Holdings table (shared RelatedList):**
- Columns: Asset (code or name, with a type badge in `investment` and `crypto` accounts), Quantity (with its unit), Unit price (with its last-updated time as defined by `valuation-timestamps`), Source, Value in the account currency or "Value missing" with its reason, and a remove action.
- The table SHALL be compact. At mobile width rows SHALL stack, and a subtle secondary "Last updated" label MAY replace the tooltip.
- There SHALL be no stale badges, warning colors or age-based states.
- Cash rows SHALL be visibly distinct and show "Cash - at par" instead of a price source.

**Add holding:**
- There SHALL be an asset-type selector offering exactly the kinds the saved account accepts, as defined by `account-holdings`: Crypto and Cash in a `crypto` account; Cash, Stock, ETF, Other and, only when the account accepts crypto, Crypto in an `investment` account.
- The instrument field depends on the type: a code for crypto, stock and ETF (for example BTC, USDT, AAPL, VOO); a currency chosen with the existing currency picker for cash; a name and an optional unit for Other.
- The price source selector depends on the type: for crypto, "Binance (automatic)" or "Manual"; for stock, ETF and Other, Manual only, shown as fixed text without a selector; for cash, none.
- With the automatic source the row SHALL show the quoted unit price and "Binance", with no editable price controls.
- A manual price SHALL be one compact integrated monetary input, for example `[ 1,000.00   USD v ]`: the amount is the primary field, and the currency is inline text with a subtle chevron inside the same box.
  - Activating the currency by click or keyboard SHALL open the existing currency picker.
  - The default currency of a new manual price SHALL be the account currency.
  - It SHALL be labeled, show a visible focus state, be keyboard operable and stay usable at mobile width.

**Editing:**
- Adding, editing and removing holdings SHALL happen inline in the account Form View draft, saved and discarded by the existing Save and Discard, with unsaved-change protection. No separate form, modal or route SHALL be used.
- Precision errors SHALL be shown inline, using the existing amount-precision messages.

**Incompatible stored holdings:** a holding of a kind its account does not accept SHALL be shown with a subtle note and only a remove action.

All values SHALL come from the API, and the web app SHALL NOT compute valuations.

#### Scenario: Tab visibility
- **WHEN** a `checking` or `credit_card` account is opened
- **THEN** no Holdings tab is shown

#### Scenario: Header total
- **WHEN** an `investment` account with a ledger balance of 1000 and holdings valued at 850 is opened
- **THEN** the header shows "Total value" 850, and neither 1000 nor "Net deposited" appears

#### Scenario: Empty and partial indications
- **WHEN** an account has no holdings, or one of its holdings has no value
- **THEN** the header shows "No holdings yet", or the known total with a subtle "Partial" indication, and never a second total

#### Scenario: Add to a crypto account
- **WHEN** the user adds a holding in a `crypto` account
- **THEN** the selector offers Crypto and Cash only, and Crypto is preselected

#### Scenario: Stock-only account
- **WHEN** the user adds a holding in an `investment` account that does not accept crypto
- **THEN** the selector does not offer Crypto

#### Scenario: Add to an investment account
- **WHEN** the user adds a holding in an `investment` account and picks Stock
- **THEN** a code field is shown, the price source is fixed as Manual, and a manual price is required

#### Scenario: Integrated price input
- **WHEN** the user opens the currency part of a manual price input by keyboard
- **THEN** the existing currency picker opens, and a new price defaults to the account currency

#### Scenario: Save and discard
- **WHEN** the user adds 0.5 BTC and presses Save, or edits a quantity and presses Discard
- **THEN** Save sends one holdings change set and shows the API valuations, and Discard shows the original quantity and sends nothing

#### Scenario: Missing value displayed
- **WHEN** a holding has no available value
- **THEN** its value cell reads "Value missing" with no last-updated time, and the header shows the known total with the partial indication

#### Scenario: Incompatible holding
- **WHEN** a `crypto` account stores a stock holding
- **THEN** the row shows a subtle note and only a remove action

#### Scenario: Timestamp on touch
- **WHEN** the user taps a market price on a phone
- **THEN** "Last updated:" followed by the formatted date and time is shown

#### Scenario: Mobile
- **WHEN** the Holdings tab is opened at mobile width
- **THEN** holdings render as stacked records with every field readable

## ADDED Requirements

### Requirement: Accepts crypto setting
For an `investment` account, new or existing, the General tab SHALL show a labeled, keyboard-operable checkbox "Accepts crypto", saved and discarded with the rest of the account draft. No other type SHALL show it. A refused save SHALL show its message at the checkbox and keep the draft.

#### Scenario: New investment account
- **WHEN** the user creates an `investment` account without touching the checkbox
- **THEN** the account does not accept crypto

#### Scenario: Untick while holding crypto
- **WHEN** the user unticks the box on an account that holds crypto and presses Save
- **THEN** the refusal is shown at the checkbox and nothing changes

#### Scenario: Crypto to investment
- **WHEN** the user changes the draft type from `crypto` to `investment`
- **THEN** the box is ticked
