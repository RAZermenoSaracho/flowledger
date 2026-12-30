## Decisions

- The opening balance is derived on read (`initialBalance` minus the contained imports), so repeated imports, edits and deletions cannot drift it.
- Stored changes of `initialBalance` reuse `TransactionCorrection` with the account id; no new table.

## Limits

Import entries in the history follow the current transactions. A transaction dated before the read but not yet in the bank balance is treated as contained. Changes made before this existed were never recorded.
