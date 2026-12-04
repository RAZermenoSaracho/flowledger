# Corrections and relations

## Correction history

`updateTransaction` appends a `TransactionCorrection` row, in the same database transaction, only when a financial field changed (`type`, `amount`, `executionCurrency`, accounts, applied amounts, fee, `date`); `deleteTransaction` always appends a final row that survives the deletion. Rows are never updated or deleted, except by deleting their owner, and are scoped by `userId`.

## Transaction relationships

`TransactionRelation` links two transactions. Currently used only for `settlement_payment` — pairs the debtor and creditor settlement transactions. These links make settlement transactions queryable as a group and filter them from the "normal" transaction view.

**Related transactions.** `GET /transactions/:id` does not expose `TransactionRelation` rows (they point at the counterparty's transaction). It returns `relatedSettlements`, `relatedTransactions` and `settlementOrigin`, derived from the `SettlementRequest` chain and always scoped to the caller. An original shared expense the caller owns lists `relatedSettlements`: every settlement request of its participants (pending, rejected and approved, oldest first) with the counterparty as a public user, amount, status and dates, and `transaction` set only to the caller's own settlement transaction (null while unapproved). A settlement lists its original expense in `relatedTransactions` when the caller owns it (and an empty `relatedSettlements`), otherwise only a non-navigable `settlementOrigin` summary (title, total, currency, date, owner as public user). The viewed transaction itself and the counterparty's transaction are never included.
