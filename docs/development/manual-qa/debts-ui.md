# Debts UI QA guide

Manual QA for the Debts module (Outstanding Balances, Pending Settlements, Settled History, Awaiting Acceptance, Shared Expenses) against seeded staging data. Everything is tagged `[UI QA] `; counterparties are `ui-qa-alex|blair|casey|drew@example.com`.

## Setup

Set `QA_BASE_URL` (web origin), `QA_DB_NAME` (the QA database) and `QA_VIEWER_USERNAME` (an existing account) in the environment or the local `.env`; the script aborts naming any that is missing. It refuses unless `DATABASE_URL` is on `localhost` / `127.0.0.1`, names exactly `QA_DB_NAME`, and `QA_DB_NAME` does not contain `prod`. Use a disposable QA database only.

```bash
npm run qa:debts:seed      # idempotent; a second run creates nothing
npm run qa:debts:status    # per-section counts + scenario table with direct URLs (paste below)
npm run qa:debts:cleanup   # deletes only [UI QA] records and ui-qa-*@example.com users
npx tsx database/qa/debtsUiQa.ts cleanup --dry-run   # counts only
```

- Primary viewer: log in as the primary viewer account (your own staging account). All scenarios are visible there except where "Log in as" says otherwise.
- QA user passwords are random and live only in a local credentials file (mode 600, outside the repo; the script prints its location).
- Web base URL: `QA_BASE_URL`; `npm run qa:debts:status` prints direct URLs for every scenario.

## Scenario table

The scenarios `npm run qa:debts:seed` creates. Record ids are staging-specific, so direct URLs are not listed here: run `npm run qa:debts:status` after seeding to print them, and regenerate after a cleanup and reseed.

| Section | Record | Expected state | Feature tested | Log in as |
|---|---|---|---|---|
| Outstanding | [UI QA] Outstanding - I owe Alex (dinner) | I owe Alex 40.00 USD outstanding | iOwe list, balances grouping (4 debts with Alex, net 175.00) | primary viewer |
| Outstanding | [UI QA] Outstanding - I owe Alex (taxi) | I owe Alex 30.00 USD outstanding | Multiple debts with the same person | primary viewer |
| Outstanding | [UI QA] Outstanding - I owe Alex (groceries) | I owe Alex 45.00 USD outstanding | Multiple debts with the same person | primary viewer |
| Outstanding | [UI QA] Outstanding - Blair owes me (concert) | Blair owes me 60.00 USD | owedToMe list, Blair balance detail | primary viewer |
| Outstanding | [UI QA] Outstanding - Blair owes me EUR (hotel) | Blair owes me 100.00 EUR (balances total converted to USD) | Different-currency debt, preferred-currency conversion | primary viewer |
| Outstanding | [UI QA] Outstanding - Jordan owes me (manual) | Manual participant Jordan owes me 25.00 USD; no settlement request possible | Manual (non-app) debt, balances key participant:<id> | primary viewer |
| Outstanding + Shared Expenses | [UI QA] Shared Expense - Partially settled (Blair rent) | Blair share 200.00, paid 75.00, outstanding 125.00, participant status partial, expense open | Partial settlement, partially settled shared expense | primary viewer |
| Outstanding | [UI QA] Outstanding - Partially paid to Alex (internet) | I owe Alex 60.00 outstanding (40.00 already paid) | Partial settlement in the iOwe direction | primary viewer |
| Pending Settlements | [UI QA] Settlement - Requested by me (Alex 35.00) | Pending request 35.00 from me to Alex, awaiting Alex (Requests by me); outstanding 70.00, 35.00 pending | Requests by me | primary viewer |
| Pending Settlements | [UI QA] Settlement - Pending my approval (Blair 25.00) | Blair requested 25.00 (Checking); awaiting my approval | Awaiting my approval, approve/reject, batch approval | primary viewer |
| Pending Settlements | [UI QA] Settlement - Pending my approval (Blair 15.50) | Blair requested 15.50 from Cash; awaiting my approval | Batch approval (second request, different amount/account) | primary viewer |
| Pending Settlements | [UI QA] Settlement - Pending my approval (Casey 40.00) | Casey requested 40.00; awaiting my approval | Awaiting my approval from a different person (batch across people) | primary viewer |
| Settled + Shared Expenses | [UI QA] Settled - I paid Alex in full | Settled history: I paid Alex 30.00 via approved settlement | Settled history, debtor direction | primary viewer |
| Settled + Shared Expenses | [UI QA] Settled - Blair paid me in full | Settled history: Blair paid me 40.00; shared expense status settled | Settled history, creditor direction, fully settled shared expense | primary viewer |
| Settled | [UI QA] Settled - Direct settlement (Casey) | Settled history: Casey 30.00 marked paid directly (no settlement transactions) | settleDebtDirectly | primary viewer |
| Settled | [UI QA] Settled - Manual participant settled directly (Jordan) | Settled history: manual Jordan 20.00 marked paid | Direct settlement of a manual participant | primary viewer |
| Settled (rejected request) | [UI QA] Settled - Rejected request (Blair 10.00) | Blair 30.00 still outstanding; one rejected settlement request (10.00) in history; nothing pending | Rejected settlement request history | primary viewer |
| Awaiting Acceptance | [UI QA] Awaiting acceptance - Alex shared dinner (viewer + manual) | Proposed share of 30.00 awaiting my response; excluded from totals | Awaiting acceptance with a manual co-participant; accept/reject | primary viewer |
| Awaiting Acceptance | [UI QA] Awaiting acceptance - Blair shared trip (viewer + Casey) | My proposed share 50.00 awaiting response; Casey already accepted | Awaiting acceptance with another app user who accepted | primary viewer |
| Awaiting Acceptance (rejected) | [UI QA] Awaiting acceptance - Rejected by Drew | Drew rejected his 30.00 share; appears in Rejected group for me as owner | Rejected shares group (owner view) | primary viewer |
| Awaiting Acceptance (rejected) | [UI QA] Awaiting acceptance - Rejected by me (Casey) | I rejected the 35.00 share; visible to Casey (owner) as rejected, excluded from my totals | Rejected share from the participant side (log in as Casey to see the Rejected group) | ui-qa-casey@example.com |
| Awaiting Acceptance | [UI QA] Awaiting acceptance - I shared with Drew (no response) | Drew's 40.00 share is proposed; shown to me as awaiting acceptance | Awaiting acceptance, owner view; Drew can accept/reject | primary viewer |
| Shared Expenses | [UI QA] Shared Expense - Simple (Alex) | Open expense, one accepted participant, nothing paid | Simple 1-participant shared expense | primary viewer |
| Shared Expenses | [UI QA] Shared Expense - Multiple participants | 4 participants: Alex/Blair accepted, Casey proposed, Jordan manual; owner share 30.00 | Multiple participants incl. manual and unaccepted | primary viewer |
| Shared Expenses | [UI QA] Shared Expense - Cancelled | Status cancelled; Alex's share still proposed (never counted) | Cancelled shared expense | primary viewer |
| Shared Expenses | [UI QA] Shared Expense - Editable | Open, manual participant only, no payments: safe to edit/delete in the UI | Editing shared expense structure and title | primary viewer |

Other perspectives: the QA users are `ui-qa-alex`, `ui-qa-blair`, `ui-qa-casey` and `ui-qa-drew` (`@example.com`). Their passwords are only in the local credentials file. Blair owns the *Blair shared trip* expense, which tests the owner edit flow from a QA account. Alex can approve the viewer's 35.00 request. Casey sees the Rejected group.

## Checks per tab

Fill in pass/fail and notes per row.

### Outstanding Balances
- [ ] Per-person grouping and net totals (Alex: 4 debts, I owe; Blair: owes me; Casey; Jordan manual)
- [ ] EUR debt shown in EUR and converted into the preferred currency in totals
- [ ] Partially paid debts show outstanding, not share
- [ ] Balance detail `/debts/balances/<personKey>`: header inside the card (as on Accounts and Transactions); icon back arrow (top left, "Back to balances") returns to Outstanding Balances; the person is the title; per-row settlement form; selection plus "Request Selected" batch settlement

### Pending Settlements
- [ ] Two tabs, "Requests by me" and "Awaiting my approval", each with a count badge. Only one list shows at a time, `?pending=byMe|forMe` keeps the choice, and a highlighted request opens its own tab
- [ ] "Requests by me" shows the Alex 35.00 request
- [ ] "Awaiting my approval" shows Blair 25.00, Blair 15.50, Casey 40.00
- [ ] Approve one, reject one, batch-approve the rest (choose income account/category)
- [ ] `?tab=pending&settlementId=<id>` highlights the row

### Settled History
- [ ] Both directions (paid Alex / Blair paid me), direct settlements (Casey, Jordan)
- [ ] `?tab=settled&debtId=<id>` highlights the row
- [ ] Rejected request (Blair 10.00) is not pending and the debt stays outstanding

### Awaiting Acceptance
- [ ] Desktop: Accept, Reject and Reject and block sit on the right of each request. Mobile: they are only in the card's three-dot menu
- [ ] Shared list layout: "Awaiting your response" and "Rejected" groups, record count, and titles that link to the Shared Expense Form View
- [ ] Alex dinner (viewer + manual) and Blair trip (viewer + Casey) are accept/reject-able and excluded from totals
- [ ] Rejected group shows Drew's rejection (owner view); log in as Casey to see the share the primary viewer rejected
- [ ] Drew's unanswered share shows as awaiting for the owner
- [ ] `?tab=awaiting&sharedExpenseId=<id>` highlights the row

### Shared Expenses
- [ ] Simple, Multiple participants (incl. manual, unaccepted), Partially settled, fully settled (Blair paid me in full), Cancelled, Editable
- [ ] Clicking a row opens `/debts/shared-expenses/<id>`, and no form appears above the list
- [ ] Form View: the back arrow returns to `/debts?tab=sharedExpenses`, the General tab edits title and status (Save/Cancel appear only when dirty), and the Participants tab lists shares, paid amounts, status and response
- [ ] Record actions, then "Manage participants", opens the transaction's Sharing tab; its back arrow returns to the shared expense
- [ ] "Add shared expense" opens `/transactions/new?shared=1&tab=sharing` with sharing on; the back arrow (like a menu link or browser Back) asks to discard, then returns to Shared Expenses
- [ ] Search, filters, group-by status and sort still work on the list
- [ ] Expenses where the primary viewer is only a participant (Alex/Blair/Casey owned) are not editable by the primary viewer

## Notes
- Settlement approvals create real transactions on both sides (`Settlement: [UI QA] ...`); cleanup removes the primary viewer's side too.
- If a scenario fails mid-way the seed reports it and continues; run `cleanup` then `seed` to repair it.
