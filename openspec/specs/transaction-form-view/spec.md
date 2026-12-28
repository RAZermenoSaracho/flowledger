# transaction-form-view Specification

## Purpose
Linkable, directly editable transaction view with prefilled drafts, atomic save, and Details, Sharing, Related transactions and Related settlements tabs.

## Requirements

### Requirement: Transaction fields edit directly

The transaction view at `/transactions/:id` SHALL let the user edit its fields in place on the shared Form View foundation, with no Edit button and no separate edit mode. Changes SHALL be saved together as one batch through the compact Save and Discard controls in the header actions, which are enabled only while the draft differs from the stored transaction.

#### Scenario: Edit without entering a mode
- **WHEN** a user opens a transaction and changes its description
- **THEN** the field is editable immediately and no Edit button exists
- **AND** the header Save and Cancel controls appear

#### Scenario: Batch save
- **WHEN** the user changes the description and the category and saves
- **THEN** one update request carries both fields

#### Scenario: Cancel
- **WHEN** the user changes a field and cancels
- **THEN** the stored values are shown immediately and Save and Cancel are hidden again

#### Scenario: Compact controls
- **WHEN** the view renders on any width
- **THEN** Save and Cancel are compact icon buttons in the header row, not a sticky bottom bar; a stored transaction offers Delete (with confirmation) in the header "Record actions" menu; and a "Back to transactions" link sits above the title

#### Scenario: Another user's transaction
- **WHEN** a user opens `/transactions/:id` for a transaction owned by someone else
- **THEN** the not-found state is shown and no data is exposed

### Requirement: Existing validation and business rules hold

The view SHALL enforce every validation and business rule enforced by the current create and edit forms, including the field couplings below. A transaction SHALL NOT be savable in an invalid in-between state, and when a rule fails the view SHALL show the error on the offending field.

#### Scenario: Transfer without destination
- **WHEN** the user selects type transfer and leaves the destination account empty or equal to the source
- **THEN** Save is blocked and an error is shown on the destination field

#### Scenario: Invalid amount
- **WHEN** the user enters an amount that fails the shared schema
- **THEN** Save is blocked and an error is shown on the amount field

#### Scenario: Server rule failure
- **WHEN** the server rejects a save with an error naming a field
- **THEN** the draft is kept and the error shows on that field

#### Scenario: Partial or network failure
- **WHEN** a save fails with a 400, 409 or network error
- **THEN** the draft is kept, the stored transaction is unchanged on the server, and Save can be retried

### Requirement: Coupled fields follow domain rules

Field couplings SHALL be implemented as pure functions owned by the Transactions page and used by both the new-draft and existing-transaction views.
- Choosing an account SHALL set the transaction currency from that account.
- Choosing type transfer SHALL clear category, group, sharing and `creditCardKind`, and SHALL require a destination account different from the source.
- When the account is a credit card, a "Card entry" field SHALL be shown:
  - for income: Payment, Refund (which asks for the refunded category, stored as `expenseOffsetCategoryId`), Cashback or Other credit;
  - for expense: Interest or Charge.

  Card income does not ask for a category.

  Choosing any other account or type SHALL clear it.
- Changing group SHALL reset the category and force sharing to match the group rule.

#### Scenario: Account sets currency
- **WHEN** the user selects an account whose currency is EUR
- **THEN** the transaction currency becomes EUR

#### Scenario: Transfer clears related fields
- **WHEN** the user changes the type to transfer on a transaction with category, group and sharing set
- **THEN** category, group and sharing are cleared

#### Scenario: Card entry only on cards
- **WHEN** the user switches the account of an income classified Payment from a card to a checking account
- **THEN** the Card entry field disappears and the classification is cleared

#### Scenario: Group change resets category
- **WHEN** the user changes the group
- **THEN** the category is reset and sharing follows the group rule

### Requirement: Saving keeps the stored execution time

Saving a transaction SHALL send `date` only when the user changed the date and time field, so saving other fields never overwrites the stored execution instant. Date and time behavior otherwise SHALL follow the `transaction-datetime` capability.

#### Scenario: Other field saved
- **WHEN** a transaction stored as `2026-05-31T21:33:15.979Z` has only its description changed and saved
- **THEN** the update request contains no `date`
- **AND** the stored instant is unchanged

#### Scenario: Date changed
- **WHEN** the user at UTC-6 changes the field to June 2, 2026, 3:33 PM and saves
- **THEN** the request sends `2026-06-02T21:33:15.979Z`

### Requirement: View is organized in Details, Sharing, Related transactions and Related settlements tabs

The view SHALL render tabs Details, Sharing, Related transactions and Related settlements through the shared Form View. Switching tabs SHALL NOT discard or prompt on the draft. The Related transactions tab SHALL list, derived server-side from the settlement chain, the original expense of a settlement (navigable only when the viewer owns it, otherwise a non-navigable summary). The Related settlements tab SHALL list, on an original expense the viewer owns, every settlement request of its participants including pending and rejected ones, with the counterparty as a public user, amount, requested date and status, and a link only to the viewer's own settlement transaction once it exists. Both are read-only, SHALL never list the transaction itself or expose a counterparty's transaction, account, category, notes or payment info, and each SHALL be hidden when empty. The originating imported provider record is shown in the Details tab, not Related. Extending the Sharing tab for existing transactions belongs to the `transaction-sharing-conversion` capability.

#### Scenario: Tab switch keeps the draft
- **WHEN** the user edits the description, opens Sharing, then returns to Details
- **THEN** the edit is still present and unsaved

#### Scenario: Related lists
- **WHEN** the owner views an original shared expense settled by two participants
- **THEN** the Related settlements tab lists both requests (including a pending one without a transaction link) with their counterparties, linking only the owner's own settlement transactions, and the Related transactions tab is hidden

#### Scenario: Settlement shows its origin
- **WHEN** a participant views their settlement transaction
- **THEN** the Related transactions tab shows a non-navigable summary of the shared expense and its owner, and not the settlement itself or the owner's transactions

#### Scenario: Imported source in Details
- **WHEN** a transaction was imported from a provider
- **THEN** the Details tab shows the provider date and the Related tabs do not list the import

#### Scenario: Related hidden when empty
- **WHEN** a transaction has no related records
- **THEN** neither Related tab is shown

### Requirement: Legacy edit links redirect

A request for `/transactions/:id/edit` SHALL redirect to `/transactions/:id`.

#### Scenario: Old edit link
- **WHEN** a user opens a saved `/transactions/abc/edit` link
- **THEN** the browser lands on `/transactions/abc` showing the editable view

### Requirement: New transaction drafts open at their own URL

`/transactions/new` SHALL open an unsaved draft that creates nothing until the user saves. Initial values MAY be supplied through whitelisted query parameters, which include `transferToAccountId` and `creditCardKind`. Unknown or invalid parameters SHALL be ignored. The list page's add control SHALL open this route, and the inline create card SHALL no longer exist. A new draft SHALL default the date and time to now.

#### Scenario: Prefilled draft
- **WHEN** a user opens `/transactions/new?type=expense&amount=25&description=Lunch`
- **THEN** the draft shows those values and no transaction exists yet

#### Scenario: Prefilled card payment
- **WHEN** a user opens `/transactions/new?type=transfer&amount=4000&transferToAccountId=<card>`
- **THEN** the draft is a transfer into that card for 4000, and the user still chooses the source account

#### Scenario: Prefilled external payment
- **WHEN** a user opens `/transactions/new?type=income&accountId=<card>&creditCardKind=payment&amount=4000`
- **THEN** the draft is an income on the card, classified as a payment

#### Scenario: Leave without saving
- **WHEN** the user cancels or navigates away from a prefilled draft
- **THEN** no transaction is created

#### Scenario: Save creates one transaction
- **WHEN** the user saves a valid new draft
- **THEN** one transaction is created and the user lands on its `/transactions/:id` view

#### Scenario: Invalid parameter ignored
- **WHEN** the URL carries an unknown parameter or `amount=abc`
- **THEN** that value is ignored and the form opens with defaults for it

#### Scenario: Create from the list
- **WHEN** the user activates the add control on the transactions list
- **THEN** the app opens `/transactions/new`

### Requirement: New drafts keep create-time sharing

The Sharing tab of `/transactions/new` SHALL offer a shared toggle, a title and a participants list (`RelatedList` in draft mode) with editable shares, remove, an equal-split helper and a footer showing allocated, owner share and unallocated amounts. Saving a shared draft SHALL send the nested `sharedExpense` in a single `POST /transactions`. No new endpoint SHALL be introduced.

#### Scenario: Create a shared transaction
- **WHEN** a user enables sharing on a new draft, adds a participant and saves
- **THEN** one `POST /transactions` carries the `sharedExpense` payload and the transaction is created shared

#### Scenario: Edit participant shares directly
- **WHEN** the user changes a participant's share cell on a new draft
- **THEN** the footer totals update immediately and nothing is sent until Save

#### Scenario: Create failure keeps the draft
- **WHEN** the create request fails
- **THEN** no transaction or shared expense exists, the draft is kept and Save can be retried

### Requirement: Update accepts an optional sharedExpense

`updateTransactionSchema` SHALL accept an optional `sharedExpense`: `{ enabled: false }` or `{ enabled: true, title?, participants: [{ id?, userId? | manualName?, share }] }`. `PUT /transactions/:id` SHALL remain a single request whose effects are all-or-nothing. Existing-transaction behavior for this field is defined by `transaction-sharing-conversion`.

#### Scenario: Schema accepts the field
- **WHEN** a body with a valid `sharedExpense` is validated
- **THEN** it passes, and an invalid shape (negative share, missing participants when enabled) fails

### Requirement: View works at mobile width

The transaction view and new-draft view SHALL be fully usable at mobile width, with stacked field rows, stacked participant rows, and the header actions reachable without horizontal scrolling.

#### Scenario: Mobile edit and save
- **WHEN** a user edits and saves a transaction at 375px width
- **THEN** every field is operable and Save is reachable

### Requirement: Amount cannot drop below existing shares

`updateTransaction` SHALL reject an amount lower than the sum of the transaction's existing participant shares with a 400 naming the `amount` field, on the web API, `/v1`, and MCP. The view SHALL show it on the amount field.

#### Scenario: Amount below shares
- **WHEN** a transaction shared with participant shares totalling 60 is updated to amount 50
- **THEN** the request is rejected with a 400 on `amount`, the stored amount and shares are unchanged, and the view shows the error on the amount field with the draft kept

#### Scenario: Amount at or above shares
- **WHEN** the same transaction is updated to amount 60
- **THEN** the update succeeds

### Requirement: Shared prefill on new transactions
`/transactions/new` SHALL accept the whitelisted query parameter `shared=1`. When present, the new draft SHALL start with sharing turned on. Any other value SHALL be ignored. Combined with `tab=sharing`, the view SHALL open on the Sharing tab.

#### Scenario: Start a shared transaction
- **WHEN** `/transactions/new?shared=1&tab=sharing` is opened
- **THEN** the Sharing tab is shown with sharing on and nothing is created until Save

### Requirement: Origin-aware back arrow
The transaction record view's back arrow SHALL return to the in-app view that opened it, when that view passes its path as navigation state. The path SHALL be accepted only when it is an app-relative path starting with a single `/`. In every other case the back arrow SHALL navigate to `/transactions`. The origin SHALL be kept when saving a new transaction navigates to its stored record view.

#### Scenario: Opened from a shared expense
- **WHEN** the owner opens a transaction through "Manage participants" on a shared expense and activates the back arrow
- **THEN** the shared expense record view opens

#### Scenario: Opened directly
- **WHEN** a transaction is opened from the Transactions list or a typed URL
- **THEN** the back arrow navigates to `/transactions`

### Requirement: Details fields follow the entry order

The Details tab SHALL order its fields, in reading and keyboard order, as: Type, Name, Amount, Currency, account and destination fields with their converted amounts and fee, classification (card entry, category, group), date and time, then notes. Fields that do not apply SHALL stay absent.

#### Scenario: Expense
- **WHEN** a new expense is opened
- **THEN** Type is first, Currency follows Amount, and Notes is last

#### Scenario: Cross-currency transfer
- **WHEN** a transfer's currencies differ from an account's
- **THEN** each converted amount follows the account it belongs to
