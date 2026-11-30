## Why

In-app notifications only reach users who have FlowLedger open. Users want native browser/OS notifications (even with the page closed) and an unread badge on the installed mobile web app icon, without duplicating the notification source of truth or leaking financial details onto lock screens.

## What Changes

- Add standard Web Push (VAPID, `web-push` package) delivery for existing `Notification` rows, opt-in per device.
- Add `PushSubscription` (one row per device) and `Notification.pushedAt` (outbox marker) via an additive migration.
- Add `GET /push/config`, `POST /push/subscriptions`, `DELETE /push/subscriptions`.
- Add an API-side dispatcher that, after commit, pushes recent unpushed notifications to the recipient's subscriptions with a privacy-safe generic payload.
- Add a hand-written service worker (`apps/web/public/sw.js`): show notification, set app badge, focus/open the target on click.
- Add a "Browser notifications" per-device toggle in Profile preferences with honest status (unsupported, blocked, install-required on iOS, enabled), and an app badge synced to the in-app unread count.
- New optional env vars `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; push is disabled when absent.

## Capabilities

### New Capabilities
- `browser-push-notifications`: opt-in Web Push delivery of existing notifications, subscription lifecycle, privacy-safe payload, and PWA app badge.

### Modified Capabilities

None. In-app notifications are unchanged and independent.

## Impact

- `database/prisma`: new model, new nullable column, migration.
- `apps/api`: new `push` module, dispatcher started from `server.ts`, env schema.
- `apps/web`: service worker, registration, Profile preferences section, badge hook.
- `packages/shared`: push schemas and a notification-target helper shared by API and service worker payloads.
- Dependency: `web-push` (apps/api).

## Non-goals

Per-category toggles, rich/financial payloads, native mobile apps, offline caching or workbox.
