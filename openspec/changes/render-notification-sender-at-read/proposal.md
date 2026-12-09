## Why

Notification text bakes the sender's label (`userLabel()`) into `Notification.message` at send time. When a user later switches to username-only or renames, other users still see the old name, so an identity the user chose to hide stays visible (Odoo #168).

## What Changes

- Add nullable `Notification.senderUserId` (FK to `User`, `onDelete: SetNull`, no index: it is only read through the already-scoped `userId` query) via one additive Prisma migration, `notification_sender_user`. No raw SQL, no backfill.
- The eight send sites in shared-expenses and debts store `{sender}` (`SENDER_PLACEHOLDER`) instead of the label, and `createNotifications` persists `senderUserId`.
- `listNotifications` and `markNotificationRead` replace `{sender}` with the sender's current `userLabel` using one batched user query per call (no N+1) and drop `senderUserId` from the response, so the web, `/v1` and MCP `list_notifications` outputs keep their shape.
- A deleted sender renders as "Someone".
- Existing rows are NOT rewritten: they have no `senderUserId` and keep their stored text. Fixing them would need a separate data reset of the test `Notification` table, which needs the owner's explicit approval and is not part of this change.
- Out of scope: Web Push payloads (generic text, unaffected) and already-delivered pushes.

## Capabilities

### Modified Capabilities
- `public-user-identity`: notification text shows the sender's current label.

## Impact

`database/prisma/schema.prisma` and migration; `notifications/services/{create,read,update}.service.ts`, new `notifications/utils/senderPlaceholder.ts`; the send sites in `debts/services/{create,update,reversal}.service.ts` and `shared-expenses/services/{apply,update}.service.ts`; `docs/domains/notifications/README.md`.
