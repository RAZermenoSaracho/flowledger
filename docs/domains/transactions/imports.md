# Imported-transaction review

FlowLedger intentionally separates imported provider transactions from user-owned transactions.

Imported data flow:

Provider → `ProviderImportedTransaction` → User Review → `Transaction`

Benefits:

- Prevents accidental imports
- Allows categorization before creation
- Preserves original provider metadata
- Supports future reconciliation workflows

## Related

- How provider transactions land as `pending` rows (webhooks, scheduler, resync): [Syncfy integration](../../integrations/syncfy.md#credential-refresh-processing) and its [data flow summary](../../integrations/syncfy.md#data-flow-summary).
- The `ProviderImportedTransaction` model and its statuses: [Data model](../../architecture/data-model.md).
- Category type enforcement on imported transactions: [Categories](categories.md).
- Cross-currency rules for importing (single import with `accountAmount`, batch import limits): [Decimal-string amounts](../../api/README.md#breaking-decimal-string-amounts).
