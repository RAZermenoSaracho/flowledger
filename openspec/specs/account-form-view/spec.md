# account-form-view Specification

## Purpose
Linkable, directly editable account view on the shared Form View, with General and Transactions tabs and server-paginated related transactions.

## Requirements

### Requirement: Linkable account view

Clicking an account SHALL open that account's own view at a linkable URL (`/accounts/:id`). Only the account's owner SHALL be able to reach it; any other id, including another user's account, SHALL show the same not-found state.

#### Scenario: Open from the list
- **WHEN** a user clicks an account in the list
- **THEN** the browser navigates to `/accounts/<id>` showing that account's details

#### Scenario: Direct link
- **WHEN** the owner loads `/accounts/<id>` directly or reloads it
- **THEN** the account view renders, including for an archived account

#### Scenario: Another user's account
- **WHEN** a user opens `/accounts/<id>` for an account owned by someone else, or an id that does not exist
- **THEN** a not-found state is shown and no account data is revealed

### Requirement: Direct editing through the shared Form View

The account view SHALL let the user edit name, type, identifier, currency and initial balance directly, validated with the shared account schema, and saved together as one batch through the shared Form View lifecycle. The account domain SHALL NOT keep its own copy of that lifecycle (draft, dirty state, Save/Discard, saving and error handling).

#### Scenario: Edit without an Edit button
- **WHEN** an account view is opened
- **THEN** every editable field is a live control with no Edit button or edit mode, and typing changes the draft directly

#### Scenario: Edit and save
- **WHEN** the user changes one or more fields and presses Save
- **THEN** all changes are saved in one request and the view shows the updated values

#### Scenario: Invalid value
- **WHEN** a field value is invalid (for example an empty name)
- **THEN** the error is shown next to the field and Save is blocked

#### Scenario: Cancel
- **WHEN** the user presses Cancel with unsaved changes
- **THEN** the draft reverts to the saved values immediately

#### Scenario: Save rejected by the server
- **WHEN** the server rejects the save
- **THEN** the draft is kept and the error is displayed

### Requirement: Account view tabs and related transactions

The account view SHALL pass `tabs` to the shared Form View:
- "General": all editable fields, type sections and the sync panel.
- "Transactions".
- For `credit_card` accounts only, a third tab, "Credit card".
- For `investment` and `crypto` accounts only, a "Holdings" tab, defined in "Holdings tab".

**Transactions tab:**
- It SHALL list the account's transactions newest first (date descending, then id descending).
- They SHALL be loaded server-side 20 rows at a time through the existing `GET /transactions` endpoint filtered by `accountId`.
- It SHALL use the shared related-transactions list, which the Group view also uses. That list provides:
  - the standard transactions search bar, with the same fields, operators, AND/OR groups, chips, grouping and sorting as the Transactions page;
  - the shared pagination control showing the editable record range with Previous/Next;
  - loading, empty and error states.
- Each row SHALL link to the transaction and show date, category and amount.
- The account (or group) scope SHALL be applied outside the user's filters and AND-ed with them, so filters can only narrow it.
- No new endpoint is introduced for this tab, and ownership remains enforced by the server.

**Credit card tab:**
- It SHALL show these figures: outstanding debt, credit limit, available credit, utilization, next closing date, next payment due date, the current amount to pay to avoid interest with its status, and the interest estimate, labeled "Estimated", next to the confirmed interest.
- Over-limit cards SHALL be highlighted, and so SHALL overdue or outstanding amounts.
- It SHALL show a billing-periods table on the shared list components, paginated 12 periods at a time. The columns are:
  - period start;
  - period end;
  - payment due;
  - debt at closing;
  - credits ("Payments & credits"), with an informational breakdown into transfers, external payments, refunds, cashback and other credits;
  - remaining to avoid interest;
  - status.
- The table SHALL be readable at mobile width as stacked records.
- Selecting a period SHALL open the account's Transactions tab with a removable "Billing period" condition in its search bar, not a separate filter control:
  - the condition uses the period's exact start and end instants from the API (half-open, in the card's billing time zone), and its chip shows the dates in that zone;
  - it combines with any other condition, appears read-only in the filter editor and is not offered in the field picker;
  - while it is present, transfers into the card are included, matching how billing counts them;
  - it is carried in the URL (`periodStartAt`, `periodEndAt`), so refresh, back/forward and the period link restore it; removing the chip clears it from the URL and keeps the other filters.
- There SHALL be no statement editing.
- It SHALL offer these actions:
  - "Pay": a prefilled transfer draft into this card for the current remaining amount;
  - "Record external payment": a prefilled income draft on this card classified `payment`;
  - "Record interest charge": a prefilled expense draft on this card classified `interest`.
- For an unconfigured card, it SHALL prompt the user to set the billing configuration on General.

All figures in the Credit card tab SHALL come from the API. The web app SHALL NOT compute balances or allocation.

#### Scenario: Tabs shown
- **WHEN** an account view is opened
- **THEN** the General and Transactions tabs are shown, plus Credit card for a `credit_card` account and Holdings for an `investment` or `crypto` account, and General is active

#### Scenario: Paging
- **WHEN** the user opens Transactions and presses Next
- **THEN** rows 21 to 40 are requested with the same `accountId` filter and shown, and Previous returns to rows 1 to 20

#### Scenario: Empty and error
- **WHEN** the account has no transactions, or the request fails
- **THEN** an empty message, or an error message, is shown instead of rows

#### Scenario: Pay from the card
- **WHEN** the user presses Pay with 4000 remaining
- **THEN** `/transactions/new` opens as a transfer into this card for 4000, nothing is created until Save, and the back arrow returns to the Credit card tab

#### Scenario: Billing periods table
- **WHEN** a configured card with six closed periods is opened on the Credit card tab
- **THEN** the open period and the six closed periods are listed newest first, with every column filled from the API

#### Scenario: Period drill-down
- **WHEN** the user selects the period from 2027-01-21 to 2027-02-20
- **THEN** the Transactions tab opens with a "Billing period" chip, listing the card's transactions and the transfers into it within that period's exact boundaries

#### Scenario: Removing the period condition
- **WHEN** the user has a Billing period and a name condition and removes the Billing period chip
- **THEN** the name condition stays, the period leaves the URL, and the list returns to the account's own transactions

#### Scenario: Estimate is distinct
- **WHEN** a period has an estimate and a confirmed interest charge
- **THEN** both are shown, the estimate is labeled "Estimated", and only the confirmed charge exists as a transaction

### Requirement: Account actions remain available

The account view SHALL show the account's sync status and sync controls where the account is synced, and SHALL offer archive (or restore) and delete in the header "Record actions" menu. The view SHALL link back with "Back to accounts". Delete SHALL always open, before any delete request is sent (even for an account with no transactions or holdings), an accessible confirmation dialog that states the deletion is irreversible, that the account's transactions are kept but lose their account link (transfers lose that leg) and that its holdings are deleted, recommends archiving and offers "Archive instead" (not offered for an account that is already archived), and SHALL require typing the account name before the delete is enabled. After delete the user SHALL return to the accounts list.

#### Scenario: Synced account
- **WHEN** a synced account is opened
- **THEN** its sync status and sync controls are shown

#### Scenario: Archive and restore
- **WHEN** the user archives an active account, or restores an archived one
- **THEN** the account's state changes and the view reflects it without losing a dirty draft

#### Scenario: Delete
- **WHEN** the user types the account name and confirms deleting the account
- **THEN** the account is removed and the user returns to the accounts list

#### Scenario: No request before confirmation
- **WHEN** the user chooses Delete on any account and has not yet confirmed in the dialog
- **THEN** no delete request is sent, and the dialog shows the account's transaction and holding counts from the account list

#### Scenario: Delete not yet confirmed
- **WHEN** the name field does not match the account name
- **THEN** the delete button is disabled

#### Scenario: Archive instead
- **WHEN** the user chooses "Archive instead" in the dialog
- **THEN** the account is archived and not deleted

### Requirement: Mobile usability

The account view SHALL be usable at mobile width: fields and actions are reachable without horizontal scrolling and inputs do not trigger iOS focus zoom.

#### Scenario: Narrow viewport
- **WHEN** the view is shown at 375px width
- **THEN** all fields and actions are usable without horizontal scrolling, and the header (back link, title, icon Save/Cancel, record actions menu) wraps without overflow, with no sticky bottom bar

#### Scenario: Desktop width
- **WHEN** the view is shown at desktop width
- **THEN** icon Save/Cancel sit top-right in the header and appear only while the draft is dirty

### Requirement: Type-specific fields and sections

The account view SHALL NOT force every account type to show identical fields. It SHALL show type-specific fields or sections only where a real difference exists.

`credit_card` accounts SHALL show a section on the General tab with:
- the credit limit;
- the statement closing day;
- the due-date rule and value;
- the billing time zone, defaulting to the device zone when first set;
- the annual interest rate.

These fields SHALL use the same draft and Save as the common fields. Every other type SHALL show only the common fields. An account type SHALL be able to add its own section within the account domain without changing the shared Form View foundation.

#### Scenario: Types with no differences
- **WHEN** a non-card account is opened
- **THEN** it shows the common fields and no type-specific section

#### Scenario: Card section
- **WHEN** a `credit_card` account is opened
- **THEN** the card configuration fields appear on General and save with the common fields in one request

#### Scenario: Adding a type section
- **WHEN** a type registers a section in the account domain
- **THEN** that section appears only for accounts of that type, under the same draft and Save, and no shared Form View file changes

### Requirement: Clear account type labels

Account types SHALL display human-readable labels wherever the type is shown or chosen, and the `checking` label SHALL make clear that it covers debit and everyday bank accounts.

#### Scenario: Checking label
- **WHEN** an account of type `checking` is displayed or the type is chosen
- **THEN** its label indicates checking, debit and everyday bank accounts, not the raw enum

#### Scenario: Other types
- **WHEN** any other account type is displayed
- **THEN** a readable label is shown instead of the raw enum value

### Requirement: Existing authorization and editability unchanged

Saving SHALL use the existing owner-scoped update, and no new account endpoint SHALL be introduced. Editing SHALL NOT be newly restricted for synced accounts.

#### Scenario: Save for another user's account
- **WHEN** an update targets an account the caller does not own
- **THEN** the server responds not-found and nothing changes

#### Scenario: Synced account edit
- **WHEN** the owner edits a synced account's fields
- **THEN** the save is allowed as it is today

### Requirement: Manual account creation view

The accounts page SHALL offer an "Add account" chooser with "Manual account" and "Sync accounts". "Manual account" SHALL open `/accounts/new`, an unsaved draft on the shared Form View with the General fields and type sections only, which creates nothing until Save and then opens the new account. "Sync accounts" SHALL keep the provider flow and SHALL be disabled while bank sync is unavailable.

#### Scenario: Manual creation
- **WHEN** the user chooses "Manual account", fills the fields and presses Save
- **THEN** one account is created and its view opens at `/accounts/<id>`

#### Scenario: Discarded draft
- **WHEN** the user leaves `/accounts/new` without saving
- **THEN** no account is created

### Requirement: Holdings tab

**Header and totals:**
- For `investment` and `crypto` accounts the Form View header SHALL show the name, the type and "Total value", taken from `holdingsValuation`.
- When the status is `partial` it SHALL add a subtle "Partial - N holdings without a value" indication, and when `empty` a "No holdings yet" indication. There SHALL be no second total.
- The UI SHALL NOT show a "Net deposited" figure or the ledger balance for these account types, and SHALL NOT show a reminder to update a cash holding.
- The accounts list and any totals widget SHALL use `holdingsValuation.value` only for these account types. Other account types SHALL look exactly as before.

**Holdings table (shared RelatedList):**
- Columns: Asset (code or name, with a type badge only in `investment` accounts and none in `crypto` accounts), Quantity (with its unit), Unit price (with its last-updated time as defined by `valuation-timestamps`), Source, Value in the account currency or "Value missing" with its reason, and a remove action.
- The table SHALL be compact. At mobile width rows SHALL stack, and a subtle secondary "Last updated" label MAY replace the tooltip.
- There SHALL be no stale badges, warning colors or age-based states.
- Cash rows SHALL be visibly distinct and show "Cash - at par" instead of a price source.

**Add holding:**
- In a `crypto` account there SHALL be no asset-type selector, and the kind is `crypto`.
- In an `investment` account there SHALL be an asset-type selector with Crypto, Cash, Stock, ETF and Other.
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

**Incompatible stored holdings:** a non-crypto holding stored in a `crypto` account SHALL be shown with a subtle note and only a remove action.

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
- **THEN** no asset-type selector is shown, and the holding is saved with kind `crypto`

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
- **WHEN** a `crypto` account stores a cash holding
- **THEN** the row shows a subtle note and only a remove action

#### Scenario: Timestamp on touch
- **WHEN** the user taps a market price on a phone
- **THEN** "Last updated:" followed by the formatted date and time is shown

#### Scenario: Mobile
- **WHEN** the Holdings tab is opened at mobile width
- **THEN** holdings render as stacked records with every field readable

### Requirement: Manual price read-only at rest

In the Holdings tab a manual unit price SHALL render as formatted text (for example `1.00 USD`), like automatic prices, and SHALL be an activatable control named like "Edit unit price of BTC".

- Activating it (click, Enter, Space or tap) SHALL show the compact money input, amount with the inline currency on one line, for that row only.
- Blur outside the price cell, Escape or Enter SHALL return it to text showing the draft value.
- A new row that needs a price SHALL start in edit mode.
- Draft, Save, Discard and unsaved-change protection SHALL be unchanged.
- Automatic prices SHALL stay read-only text with their source. No input box SHALL be shown at rest.

#### Scenario: Price at rest
- **WHEN** a holding has a manual price of 1 USD
- **THEN** the row shows "1.00 USD" as text and no input

#### Scenario: Inline edit
- **WHEN** the user activates the price by click or keyboard
- **THEN** one amount-plus-currency input appears on one line in that row

#### Scenario: Leaving edit mode
- **WHEN** the user presses Escape, Enter or clicks outside the price cell
- **THEN** the input is replaced by text showing the draft value, and the draft remains unsaved until Save

#### Scenario: Automatic price
- **WHEN** a holding is market-priced
- **THEN** its price is read-only text with its source and is not activatable

### Requirement: Initial balance hidden for holding accounts

Account creation and the General tab SHALL NOT show the Initial balance field when the type is `investment` or `crypto`, including when the type is switched to one of them in the form. Every other type SHALL keep the field. Creating a holding-type account SHALL NOT send a non-zero initial balance. The stored field is not deleted.

#### Scenario: Create investment account
- **WHEN** the user chooses type Investment or Crypto in the create form
- **THEN** no Initial balance field is shown

#### Scenario: Type switch
- **WHEN** the user switches the type between a holding type and another type
- **THEN** the field is hidden for the holding type and shown again with its stored value for the other type

#### Scenario: Other types
- **WHEN** the type is checking, savings, cash or credit card
- **THEN** the Initial balance field is shown as before

### Requirement: Net contributions line

The Transactions tab of an `investment` or `crypto` account SHALL show a subtle line `Net contributions: <amount>` in the account currency, using `contributions.net`, above or below the list.

The Transactions list of an `investment` or `crypto` account SHALL always include transfers into the account as well as its own rows, so every transfer counted in Net contributions is visible. Other account types keep their existing list scope (transfers in are added only with a billing-period filter).

- Secondary text or a tooltip SHALL read "Transfers in <incoming> · out <outgoing>".
- When `excludedCount > 0` it SHALL also say "N transfers without a recorded amount are not included".
- The line SHALL NOT appear in the header and SHALL NOT be labelled Balance, Available cash, Profit or Return.
- Other account types SHALL NOT show it. Transfers in the list display as before.

#### Scenario: Line shown
- **WHEN** an investment account has contributions with net 800, incoming 1000 and outgoing 200
- **THEN** the Transactions tab shows "Net contributions: 800.00" with "Transfers in 1,000.00 · out 200.00"

#### Scenario: Incoming transfers are listed
- **WHEN** an investment account's only transaction is a transfer into it from checking
- **THEN** its Transactions list shows that transfer, and a checking account's list without a billing-period filter still shows only its own rows

#### Scenario: Excluded transfers
- **WHEN** `excludedCount` is 2
- **THEN** the line adds "2 transfers without a recorded amount are not included"

#### Scenario: Other account types
- **WHEN** the account is a checking account
- **THEN** no net contributions line is shown

### Requirement: Billing period date editing

In the Credit card tab's Billing periods table, the Period end and Payment due cells SHALL be edited in place: the date is a keyboard-focusable button that turns the same cell into a native date input. Enter, or choosing a date and blurring, saves; Escape cancels and restores the value; an unchanged or empty value sends nothing. The table has no separate "Adjust dates" column, Edit button or expanding form, and its columns stay Period start, Period end, Payment due, Debt at closing, Payments & credits, Remaining to avoid interest, Status. Period start is not editable: it is always the previous period's end plus one day, as returned by the API. While saving, the cell SHALL show "Saving…" until the refreshed value arrives. An API rejection SHALL appear under that cell (announced politely), keep the input and the typed value, and allow correction. A manually adjusted date SHALL show a compact "Adjusted" badge, the default date and a reset-to-default icon button with an accessible name. Focus SHALL return to the date button after a save, cancel or reset. The same controls SHALL work in the stacked mobile layout.

#### Scenario: Edit and save
- **WHEN** the owner activates the Period end date, types a new date and presses Enter
- **THEN** the cell shows "Saving…", the table reloads with the new end, the following row's start moves, and the cell shows "Adjusted" with the default date

#### Scenario: Cancel
- **WHEN** the owner presses Escape while editing
- **THEN** no request is sent, the previous date is shown and focus is on the date button

#### Scenario: Rejected value
- **WHEN** the API rejects a date
- **THEN** the message appears under the cell and the input keeps the typed value

#### Scenario: Reset
- **WHEN** the owner activates the reset button of an adjusted date
- **THEN** the date returns to the default and its "Adjusted" marker disappears

### Requirement: Account cards carry the account's actions

Each account card on `/accounts` SHALL have a three-dot menu offering the same actions as the account view's menu (Archive, or Restore for an archived account, then Delete), with the same confirmation before deleting and the same error display. Opening the menu or choosing an action SHALL NOT open the account. After an action the user SHALL stay on the list, which refreshes. A refused action SHALL show the server's message on that card, or inside the confirmation dialog while it is open. The menu SHALL stay inside the viewport.

#### Scenario: Archive from the list
- **WHEN** the user chooses Archive on an account card
- **THEN** the account is archived, the list refreshes and the account view is not opened

#### Scenario: Delete from the list
- **WHEN** the user chooses Delete on an account card
- **THEN** no request is sent until the account name is typed and the deletion confirmed

#### Scenario: Refused action
- **WHEN** the server refuses an action taken from a card
- **THEN** its message is shown and the account stays in the list

### Requirement: Confirming a statement amount

On the Credit card tab, each closed period SHALL let the owner enter the bank's payment required to avoid interest, stating that it is the statement figure and not the minimum payment. A confirmed period SHALL show the confirmed amount marked as entered by the user, the calculated debt, the difference (worded plainly when the bank asks for more) and a reset. The tab summary SHALL mark a confirmed amount to avoid interest and show the current-period amount, explaining a negative one as a credit balance when there is one, as more billed than recorded when the confirmed amount exceeds the calculated debt, and otherwise as including payments dated after the statement. An amount stored on an open period SHALL be shown as not applied, with a reset. The entry SHALL say to enter the amount printed on the statement and that payments dated after closing are subtracted automatically. Controls SHALL be keyboard operable and labelled, show save errors, and not overflow at 320 px.

#### Scenario: Enter and reset
- **WHEN** the owner enters an amount for a closed period and later resets it
- **THEN** the figures update without a reload and return to the calculated values

#### Scenario: Open period
- **WHEN** the open period is shown
- **THEN** it offers no amount entry
