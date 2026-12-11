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

## Archived records

A staged row keeps its stored category when the category is archived: editing it with the unchanged `categoryId` succeeds, while choosing a different archived category is rejected with 400. Importing (single or batch, on web, REST and MCP) always requires an active category and an active linked account: a row whose linked FlowLedger account is archived is rejected with 400 (restore the account first). Linking a provider account to an archived FlowLedger account is rejected with 400, and a foreign or missing account still returns 404. The web category selects (row and batch) omit archived categories except the row's current one, labelled "(archived)".
