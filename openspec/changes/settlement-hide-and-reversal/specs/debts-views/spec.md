## ADDED Requirements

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

## MODIFIED Requirements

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
