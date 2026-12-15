## Why

`markSyncfyWebhookEventFailed` persists `error.message` (truncated) in `ProviderWebhookEvent.errorMessage`. Prisma and HTTP-client messages embed request values (emails, arguments), and the column is returned to the web client as `latestWebhookEvent.errorMessage`. #165 sanitized the logs but not this persisted copy.

## What Changes

- Failed Syncfy webhook events store a sanitized summary built from `describeError` (error name plus code when present), never the message or stack frames.
- `docs/architecture/security.md` extends the logging rule to persisted failure text.
- Out of scope: `recordInvalidWebhook` keeps the Zod validation message (field paths, low risk, raw body stored alongside by design).
- No migration; existing rows are not rewritten. The web UI does not render this field today.

## Capabilities

### Modified Capabilities
- `deployment-security`: persisted webhook failure text carries no error messages.

## Impact

`apps/api/src/modules/accounts/providers/syncfy/services/update.service.ts` and its test. Odoo #217.
