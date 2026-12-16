# debts-views Specification

## Purpose
How the Debts tabs, the per-person balance detail and the Shared Expense record view present lists, open records and navigate back. They follow the same list and record-view conventions as Accounts and Transactions.

## Requirements

### Requirement: Debts tabs use the shared list states
Every list on the Debts tabs SHALL be rendered through the shared list view: Outstanding Balances, both Settlement Requests lists, Settled History, Share Invitations and Shared Expenses. While debts are loading, each list SHALL show the shared loading state. When loading fails, each list SHALL show the shared error alert. The Debts page SHALL NOT render a separate page-level loading or error line.

#### Scenario: Debts are loading
- **WHEN** the Debts page is opened and the debts request has not resolved yet
- **THEN** the active tab's list shows the loading indicator, not its empty text

#### Scenario: Debts fail to load
- **WHEN** the debts request fails
- **THEN** the active tab's list shows an error with `role="alert"` and its header stays visible

### Requirement: Awaiting Acceptance list
The Awaiting Acceptance tab SHALL be a shared list view. Shares awaiting the viewer's response and shares the viewer rejected SHALL appear as separately labelled groups, and a group with no rows SHALL be hidden. Each row SHALL keep its Accept, Reject and Reject-and-block actions with unchanged behaviour. When the actions fit, they SHALL be shown on the right of the row, beside the share details. When they do not fit, as on mobile, they SHALL be available only through the row's three-dot actions menu, not as buttons below the content. Each row SHALL link its title to the Shared Expense record view. A share highlighted from a notification SHALL be scrolled into view and highlighted. If the highlighted share is no longer awaiting, the list SHALL say so.

#### Scenario: Awaiting and rejected shares
- **WHEN** the viewer has one share awaiting a response and one rejected share
- **THEN** the list shows an "Awaiting your response" group and a "Rejected" group, each with its row

#### Scenario: Mobile actions menu
- **WHEN** the viewer opens Awaiting Acceptance on a 375px-wide screen
- **THEN** each awaiting row shows a three-dot menu with Accept, Reject and Reject and block, and no action buttons below the row

#### Scenario: Accept from the list
- **WHEN** the viewer clicks Accept on an awaiting share
- **THEN** the share is accepted exactly as before and leaves the awaiting group

### Requirement: Person balance detail navigation
The per-person balance detail at `/debts/balances/:personKey` SHALL use the shared record-view header. The header SHALL show the person's display name as the title and an icon-only back arrow labelled "Back to balances" that navigates to `/debts?tab=balances`. The header SHALL be inside the same card as the balance content, as on other record views. The balance summary, the debt tables, per-debt settlement requests and batch settlement requests SHALL keep creating requests exactly as before; selection and request forms follow the requirements above.

#### Scenario: Header inside the card
- **WHEN** the viewer opens a balance detail on a desktop or mobile screen
- **THEN** the back arrow and the person's name are rendered inside the card that holds the balance summary and debt tables

#### Scenario: Back from a balance
- **WHEN** the viewer opens a balance from Outstanding Balances and activates the back arrow
- **THEN** the Debts page opens on the Outstanding Balances tab

#### Scenario: Settlement still works
- **WHEN** the viewer expands a debt's settlement form and submits it
- **THEN** a settlement request is created exactly as before

### Requirement: Shared Expense record view
Each shared expense SHALL have a record view at `/debts/shared-expenses/:id`, opened by activating its row in the Shared Expenses list. The view SHALL use the shared record-view header. Its title SHALL be the shared expense title. Its back arrow SHALL be labelled "Back to shared expenses" and navigate to `/debts?tab=sharedExpenses`. The view SHALL have two tabs:
- **General:** title, status, and a read-only summary of the transaction (name, amount, date) and of the debt direction.
- **Participants:** each share with its participant, kind (app user or manual), share, paid amount, status and response.

Only the owner SHALL be able to edit title and status. Edits SHALL be saved as one batch through the shared Save and Cancel controls and SHALL follow the existing shared-expense update rules. Participants SHALL see the same view read-only. A shared expense that does not exist, or that the viewer may not see, SHALL show a not-found state with a way back to the list.

#### Scenario: Owner edits the title
- **WHEN** the owner changes the title and saves
- **THEN** the shared expense is updated, the view stays open, and the list shows the new title

#### Scenario: Participant opens a shared expense
- **WHEN** a participant opens a shared expense they belong to
- **THEN** the view shows its fields and participants read-only, with no Save control

#### Scenario: Unknown shared expense
- **WHEN** the viewer opens `/debts/shared-expenses/<id>` for an id they cannot see
- **THEN** a not-found message with a link back to Shared Expenses is shown

### Requirement: Shared expense participants are managed on the transaction
The Shared Expense record view SHALL NOT duplicate participant editing. For the owner, its record actions SHALL include "Manage participants", which opens the Sharing tab of the underlying transaction's record view, and "Open transaction", which opens that transaction's record view. From there the back arrow SHALL return to the shared expense. Participants SHALL NOT see these actions.

#### Scenario: Owner manages participants
- **WHEN** the owner chooses "Manage participants"
- **THEN** `/transactions/<transactionId>?tab=sharing` opens, and its back arrow returns to the shared expense

### Requirement: Shared Expenses list opens records
The Shared Expenses list SHALL NOT render an edit form above or inside the list, and its rows SHALL NOT carry an Edit action. Activating a row SHALL open its Shared Expense record view. Rows SHALL be keyboard-focusable links. The list's add control SHALL open the new-transaction record view with sharing turned on and the Sharing tab selected. Search, filters, grouping, sorting and notification highlighting of a shared expense or participant SHALL keep working.

#### Scenario: Open from the list
- **WHEN** the viewer activates a shared expense row
- **THEN** `/debts/shared-expenses/<id>` opens and no form appears on the list page

#### Scenario: Add a shared expense
- **WHEN** the viewer activates "Add shared expense"
- **THEN** `/transactions/new` opens on the Sharing tab with sharing on, and saving creates the transaction and its shared expense together

### Requirement: Pending settlement requests in tabs
The Debts page SHALL show "Settlement Requests" and "Reversal Requests" as two independent top-level tabs, each with its own count badge, and SHALL never mix the two workflows in one list or approval UI. Each tab SHALL show "Requests by me" and "Awaiting my approval" as two sub-tabs. Only the selected sub-tab's list SHALL be shown. The selection SHALL be kept in the URL (`?tab=settlementRequests&settlementSub=byMe|forMe`, `?tab=reversalRequests&reversalSub=byMe|forMe`). A request highlighted from a notification SHALL open the sub-tab that contains it; otherwise "Requests by me" SHALL be selected (Reversal Requests opens "Awaiting my approval" when anything awaits the viewer). The legacy `?tab=pending&pending=<sub>` URL SHALL be replaced by the Settlement Requests tab with that sub-tab, or by Reversal Requests when it carries a `reversalId`; an old `tab=pending` link without a `reversalId` therefore always lands on Settlement Requests. Each Settlement Requests list SHALL keep its search, selection, batch approval, approval form and highlight behaviour, and approval drafts and selection SHALL survive switching tabs.

#### Scenario: Switch tabs
- **WHEN** the viewer is on "Requests by me" and selects "Awaiting my approval"
- **THEN** only the approvals list is shown, and the URL records the selection

#### Scenario: Highlighted approval
- **WHEN** a notification opens `/debts?tab=settlementRequests&settlementSub=forMe&settlementId=<id>` for a request awaiting the viewer's approval
- **THEN** the "Awaiting my approval" sub-tab is selected and the request is highlighted

#### Scenario: Separate workflows
- **WHEN** a reversal request is open
- **THEN** it appears only under Reversal Requests and never in the Settlement Requests lists or counts

#### Scenario: Legacy link
- **WHEN** a user opens `/debts?tab=pending&pending=forMe`
- **THEN** the URL is replaced by `?tab=settlementRequests&settlementSub=forMe`

### Requirement: Deleted originals and settlement transactions are marked

A shared expense whose original transaction was deleted SHALL stay visible to its owner and participants with an "Original transaction deleted" indicator and no link to the missing transaction, and SHALL expose the transaction fields participants need (type, date, group, category) from the stored origin, without a default currency. An approved settlement created by direct settle SHALL NOT show the indicator. An approved settlement whose caller-side transaction was deleted SHALL show "Linked transaction deleted" while status, amount and the shared figures stay unchanged. The transaction delete confirmation SHALL state that other users' shares, payments and settlements are not changed, and a failed delete SHALL show the server message. Delete group and category actions SHALL show the 409 reason and offer Archive.

#### Scenario: Participant sees a detached expense
- **WHEN** the owner deleted the original transaction of an accepted share
- **THEN** the participant's debts list shows the same outstanding amount and direction, the indicator, and no transaction link

#### Scenario: Removed settlement transaction
- **WHEN** a user deleted their approved settlement's transaction
- **THEN** their settlement row shows the indicator and the other user's row is unchanged

#### Scenario: Failed delete is explained
- **WHEN** a delete request returns an error
- **THEN** the message is shown on the list and detail pages and the record stays

### Requirement: Deleting settlements and shared expenses is confirmed and explained

The creditor SHALL see a delete action on approved settlement rows, and the owner SHALL see a delete action on the Shared Expense record view. Both SHALL use `ConfirmDialog`; the shared-expense dialog SHALL require typing the expense title and SHALL state exactly what disappears (participants, shares, payment history, settlements) and what remains (all transactions). Server errors SHALL be shown on the page. Rows the server refuses as never applied SHALL stay visible as history. A notification for a deleted expense SHALL open `/debts`, and the Debts page SHALL tolerate unknown `sharedExpenseId` and `debtId` query params. The settlement context SHALL NOT appear on the related tab of a transaction once its settlement is deleted, and the related tab SHALL tolerate a relation without a request. Status: owner-approved (2026-11-30).

#### Scenario: Creditor deletes a settlement
- **WHEN** the creditor confirms deleting an approved settlement
- **THEN** the debt shows the restored outstanding amount and the row is gone

#### Scenario: Owner deletes an expense
- **WHEN** the owner types the title and confirms
- **THEN** the expense disappears from both users' lists and their transactions remain

#### Scenario: Stale notification
- **WHEN** a participant opens a notification for a deleted expense
- **THEN** the app opens `/debts` without an error

### Requirement: Approving a settlement states and previews the automatic Transactions
The approval form SHALL, before the creditor confirms, state that approving creates a real income Transaction in the creditor's ledger and a real expense Transaction in the debtor's ledger, show the creditor's own Transaction details, show only amount, currency and date rule for the debtor's expense, and show the debt's outstanding balance before and after. The confirm button SHALL be disabled while blockers exist or a submission is pending, and failures SHALL appear as visible, actionable messages. The settlement request form SHALL tell the debtor that approval will create an expense Transaction in the chosen account.

#### Scenario: Preview shown before confirming
- **WHEN** the creditor selects a deposit account and category on a pending request
- **THEN** the form shows the income Transaction to be created and the debtor's expense amount, and the confirm button reads "Approve and create transactions"

#### Scenario: Blocker disables confirm
- **WHEN** the preview reports a blocker
- **THEN** the message is shown and the confirm button is disabled

#### Scenario: Double click
- **WHEN** the creditor clicks confirm twice
- **THEN** one request is sent and one pair is created

#### Scenario: Already approved elsewhere
- **WHEN** the server answers 409 already approved
- **THEN** the form shows the message and the debts list refreshes

#### Scenario: Debtor disclosure
- **WHEN** the debtor opens the settlement request form
- **THEN** it states that approval will create an expense Transaction in the selected account

### Requirement: Debts tabs follow the settlement lifecycle
The Debts page SHALL show its tabs in this order and with these labels: "Share Invitations" (`tab=awaiting`), "Outstanding Balances" (`tab=balances`), "Settlement Requests" (`tab=pending`), "Settled History" (`tab=settled`), "Shared Expenses" (`tab=sharedExpenses`). Share Invitations and Settlement Requests SHALL show their item counts. Tab ids and every existing query parameter SHALL keep working, and Outstanding Balances SHALL remain the tab shown when `tab` is absent or invalid. The mobile navigation SHALL use the same labels and order.

#### Scenario: Old deep link
- **WHEN** a notification opens `/debts?tab=pending&settlementId=<id>`
- **THEN** the Settlement Requests tab opens with the request highlighted

#### Scenario: Default tab
- **WHEN** the viewer opens `/debts`
- **THEN** Outstanding Balances is shown

### Requirement: Balance detail selection is limited to requestable debts
In the person balance detail, "They Owe Me" SHALL be read-only: no checkboxes and no Select All. "I Owe Them" SHALL have a single select toggle ("Select all" or "Clear selection") in the batch bar, acting only on debts that can be requested. A debt with a pending request from the viewer SHALL NOT be selectable.

#### Scenario: Creditor rows
- **WHEN** the viewer opens a balance with debts the person owes them
- **THEN** those rows show no checkbox and no selection control

#### Scenario: Single toggle
- **WHEN** the viewer selects all requestable "I Owe Them" debts
- **THEN** the toggle reads "Clear selection" and the batch action covers exactly those debts

### Requirement: Settlement request form is collapsible and shows pending requests
Each requestable "I Owe Them" debt SHALL show its request form inside a collapsed-by-default collapsible with a one-line summary, operable by keyboard. A debt with a pending request from the viewer SHALL instead show the request's amount, date, that it awaits the counterparty's approval, and whether it covers all or part of the outstanding balance, and SHALL NOT offer a new request. The status label SHALL distinguish a partial from a full pending request.

#### Scenario: Collapsed by default
- **WHEN** the balance detail opens
- **THEN** no request form fields are visible until the viewer expands a debt

#### Scenario: Partial pending request
- **WHEN** a debt has a pending request for part of the outstanding amount
- **THEN** the row shows the requested amount, date and the remaining outstanding, and no request form

### Requirement: Settlement requests give visible feedback
After a successful single or batch request the balance detail SHALL show a confirmation that the request awaits the counterparty's approval and SHALL refresh the debts views. A failed request SHALL show the server message, and SHALL refresh the debts so stale state (such as an existing pending request) is reflected. The server's checks, including the 409 for an existing pending request, SHALL NOT change.

#### Scenario: Request sent
- **WHEN** the viewer submits a valid settlement request
- **THEN** a status message confirms it awaits approval and the debt shows the pending request

#### Scenario: Stale conflict
- **WHEN** the server answers 409 because a pending request already exists
- **THEN** the message is shown and the debt refreshes to show that request

### Requirement: Settlement history supports Hide and Request reversal

Each visible settlement row SHALL offer "Hide" to both parties with a confirmation stating that the settlement is removed from their history and the debt and transactions are unchanged, and "Request reversal" on applied approved rows. Reversed settlements SHALL show a "Reversed" badge and remain in history, with the attempt timeline (who, what, when). The request dialog SHALL state that nothing changes until the other person approves, show the caller's own settlement transaction (from existing data) and offer a default-off checkbox to remove it. A pending reversal SHALL appear as a card in the counterparty's awaiting-approval view with Approve and Reject (own consent checkbox and own transaction) and as a Cancel card for the requester. After approval the result SHALL state the caller's transaction outcome and, when kept, what to do. Server errors SHALL be shown.

#### Scenario: Hide copy
- **WHEN** a user hides a settlement
- **THEN** the dialog says the debt stays settled and nothing else changes, and afterwards the row is gone from that user's history only

#### Scenario: Pending reversal card
- **WHEN** the counterparty opens awaiting approval
- **THEN** the card names the person, amount and expense, and approving requires an explicit choice about their own transaction

#### Scenario: Reversed badge
- **WHEN** a reversal was approved
- **THEN** the row shows Reversed and both parties still see it unless they hid it afterwards

#### Scenario: Kept transaction guidance
- **WHEN** approval kept the caller's transaction
- **THEN** the result explains why and that they can delete or adjust it themselves

### Requirement: Reversal decisions give persistent feedback
Each reversal card SHALL explain, without ids, who asked, which settlement and amount, what happens to the debt (outstanding again), what happens to each person's settlement transaction, what the requester chose, what "Also remove my transaction" means, and what Approve, Reject and Cancel do. Reject and Cancel SHALL ask for confirmation. The outcome of every approve, reject or cancel SHALL be shown in a dismissible sticky banner above the tabs (`role="status"` on success, `role="alert"` on error) that takes focus and persists across the card leaving the list, refetches and tab switches until dismissed. After an approval the banner SHALL link to the reversed settlement in Settled History. All actions of a card SHALL be disabled while its decision and refetch are pending. A 409 SHALL show "This request was already processed — the list has been refreshed." and refresh the lists.

#### Scenario: Approval banner persists
- **WHEN** the viewer approves a reversal and the refetched list no longer contains the card
- **THEN** the success banner with the outcome and a Settled History link stays visible until dismissed

#### Scenario: Already processed
- **WHEN** the server answers 409 to a reversal decision
- **THEN** an alert states the request was already processed and the lists are refreshed

### Requirement: Reversed settlements are discoverable in Settled History
A reversed settlement makes its debt outstanding again, so Settled History SHALL show, below the settled debts, a "Reversed settlements" section listing debts that have a visible reversed settlement (`reversedSettlementDebts`, computed by the debts read service for REST, `/v1` and MCP alike). Each entry SHALL show the Reversed badge, the attempt timeline with distinct Approved, Rejected and Cancelled outcomes, an explicit "Outstanding again" amount and a link to the debt. `/debts?tab=settled&settlementId=<id>` SHALL highlight and scroll to that settlement.

#### Scenario: Find a reversed settlement
- **WHEN** a user follows the approval banner link
- **THEN** Settled History opens with the reversed settlement highlighted and its debt labelled as outstanding again

### Requirement: Balance rows link to their Shared Expense

In the person balance detail, every debt row in "They Owe Me" and "I Owe Them" SHALL show a "View shared expense" link to `/debts/shared-expenses/<id>` using the debt's real `sharedExpenseId`, never a title match. A row without a `sharedExpenseId` SHALL show no link. A target the viewer cannot see or that no longer exists SHALL show the Shared Expense not-found state. On large screens "Request Selected" SHALL sit at the far right of the batch action row, as "Settle Selected" does.

#### Scenario: Open the related Shared Expense
- **WHEN** the viewer activates "View shared expense" on a balance row
- **THEN** the Shared Expense record view of that debt's shared expense opens

#### Scenario: Debt without a shared expense id
- **WHEN** a debt row has no `sharedExpenseId`
- **THEN** no link is shown
