## Why

Odoo #204. The Debts balance detail and settlement request flow are confusing:

- "They Owe Me" rows have selection checkboxes and a Select All button, but the creditor has no batch action; only the debtor can request settlements (`POST /debts/:id/settlement-request`, `/settlement-requests/batch`), and creditors approve in the Pending tab. The checkboxes do nothing.
- "I Owe Them" has two Select All controls (per-table toggle and the batch bar pair) with different behaviors.
- Every "I owe them" debt shows a full always-expanded form (amount, account, converted amount, category).
- Submitting can fail with 409 "A pending settlement request already exists for this debt" while the button still looks available: the server allows one pending request per debt (`debts/services/create.service.ts`), but the web only hides the form when `outstanding - pending` is zero, so a partial pending request leaves the form visible. Mutation errors are not shown at all, and success has no confirmation.
- The tab order and names do not follow the workflow.

## What Changes

Web only. No API, shared schema, REST, `/v1` or MCP change; no accounting or settlement change; Transactions stay the only money movement. The server 409 and amount checks stay.

- Remove the actionless selection from "They Owe Me" (creditor rows are read-only, with a pending-request note linking to the approvals sub-tab).
- One contextual select toggle ("Select all" / "Clear selection") per list, inside the batch bar, for "I Owe Them" only; checkboxes only on debts that can be requested.
- Per-debt request form becomes a native collapsible (`<details>`), collapsed by default, with a one-line summary.
- A debt with an existing pending request from the viewer shows the request (amount, date, partial/full, awaiting approval) instead of the form.
- Visible success confirmation and visible server errors for single and batch requests; a 409 or stale state refetches debts.
- Clear status text per debt: outstanding, requested, remaining after request.
- Tab labels and order follow the lifecycle; tab ids and all query params are unchanged.

## Capabilities

### Modified Capabilities
- `debts-views`: tab names and order, balance detail selection and request form, request feedback.

## Non-goals

- Allowing several pending requests per debt, or changing the 409 rule.
- A creditor-initiated request or a creditor batch action.
- Batch atomicity (batch creates sequentially; the web prevents known conflicts up front).
- #202 automatic transaction creation; #197 deletion UI (this change must not alter it).
- A global toast system (inline `role="status"` / `role="alert"` messages are enough).
