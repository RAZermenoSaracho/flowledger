## Decisions

- `initialBalance` stays the only opening balance: imports, edits and deletions of contained rows adjust it and record the change, so reads and billing need no special case.
- History reuses `TransactionCorrection` with the account id; no new table.

## Limits

A transaction dated before the fetch but not yet in the bank balance is treated as contained. The fetch time is ours, not the bank's. Changes made before this existed were never recorded.
