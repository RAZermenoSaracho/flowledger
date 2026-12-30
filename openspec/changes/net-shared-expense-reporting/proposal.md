## Why
Category budgets and net reports counted a shared expense in full for the payer (#295), and settlement money was only recognised by following links that unsharing, deleting a record or paying by hand destroy, so it could be counted or deducted twice.

## What Changes
- A durable mark, `Transaction.isSettlement`: a marked record is money moving between people. It counts in no income or expense figure, gross or net, and stays in lists and account balances. Settlement approval sets it; it is locked while a settlement link exists; otherwise the owner of the record can set or clear it. A marked record cannot be shared.
- Net figures: own unmarked expenses, less other participants' accepted shares, plus the user's own accepted shares (expense date, the category they chose), less unmarked offset income. Shared income mirrors it.
- The mark stays when sharing is removed or the expense deleted. What those paths should do to money already paid is a separate correction proposal; their behaviour is unchanged here.
- One shared path, so budgets, category, summary, cashflow, savings rate, `/v1` and MCP agree.
- Schema: additive `Transaction.isSettlement` and nullable, private `SharedExpenseParticipant.categoryId`.

## Data statement
The migration marks existing records that a settlement request names or that carry a `settlement_payment` relation. Both sides of that relation are payments; records with sharing attached are never marked. It runs on staging or production only after the owner approves the exact SQL.

## Effect on past figures
Recomputed on read. Settlement income and payments leave income and expense totals. A debtor's share moves to the expense's date, Uncategorized until a category is chosen.

## Later changes (same task)
Choosing and changing the category of an accepted share, group-category lines in personal budgets, and "Show records" on category totals.
- A share of a refund (income with an expense-offset category) moves expense reimbursement from the owner to the participant; it never counts as anyone's income.
- Shared card income counts as income for neither the owner nor a participant. Card credits still include marked records.
- "Show records" explains each expense category total with its records, the first reusable piece of financial auditability; no new list or filter.
