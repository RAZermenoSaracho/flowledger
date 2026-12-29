## Why
Category budgets and net category reports counted a shared expense in full for the payer: accepted shares were never deducted, only a settlement income filed under an offset category, on the approval date (#295).

## What Changes
- Net figures deduct each accepted share from the payer's expense, in the expense's category, currency and date.
- The income a settlement creates for a deducted share is neither net income nor a second reimbursement.
- One shared path, so budgets, category, summary, cashflow, savings rate, `/v1` and MCP agree. No schema or data change; no transaction is created or modified.

## Effect on past figures
Past months are recalculated too, because nothing is stored per month. Example: in March you paid 3,000 for dinner and two people accepted 1,000 each; they paid you in April, filed under Food. Before: March Food 3,000, April Food -2,000. After: March Food 1,000, April Food 0.

## Not included
A participant's accepted share is not counted in their reports before settlement: they have no category for it yet.
