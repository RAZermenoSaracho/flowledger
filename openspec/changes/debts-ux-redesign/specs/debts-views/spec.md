## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Debts tabs use the shared list states
Every list on the Debts tabs SHALL be rendered through the shared list view: Outstanding Balances, both Settlement Requests lists, Settled History, Share Invitations and Shared Expenses. While debts are loading, each list SHALL show the shared loading state. When loading fails, each list SHALL show the shared error alert. The Debts page SHALL NOT render a separate page-level loading or error line.

#### Scenario: Debts are loading
- **WHEN** the Debts page is opened and the debts request has not resolved yet
- **THEN** the active tab's list shows the loading indicator, not its empty text

#### Scenario: Debts fail to load
- **WHEN** the debts request fails
- **THEN** the active tab's list shows an error with `role="alert"` and its header stays visible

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
