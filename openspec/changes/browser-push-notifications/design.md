## Context

Notifications are created by `createNotifications` / `createDedupedNotifications` (mostly inside Prisma transactions, using `createMany`, which returns no ids) and by one direct `prisma.notification.create` in the Syncfy import service. Auth is an in-memory JWT plus an HttpOnly refresh cookie, so a notification click only needs to open a same-origin URL; the SPA's normal refresh flow authenticates it and `ProtectedRoute` blocks unauthenticated access. A manifest (`display: standalone`, icons incl. maskable) already exists; there is no service worker. The web app is served by Vite preview behind Cloudflare on one origin, so a root-scoped `/sw.js` works. The preview CSP has `default-src 'self'` and `connect-src 'self' <api> https: wss:`, which already permits SW script, registration and fetches; push-service endpoints are contacted by the browser, not by page CSP.

## Decisions

1. **Web Push with VAPID via `web-push`.** RFC 8291 encryption plus VAPID JWT is not a few lines; the package is the smallest correct option.
2. **Outbox dispatch instead of a hook in the create path.** Creation sites run inside transactions and `createMany` yields no ids, so pushing "after commit" from `createNotifications` is not possible without touching ~10 callers. Instead `Notification.pushedAt` (nullable) marks delivery attempted. An API-side interval (15 s, only when VAPID is configured) claims rows with `pushedAt IS NULL`, `readAt IS NULL` and `createdAt` within the last 10 minutes by atomic `updateMany`, then sends. Rows older than the window are ignored, so no backfill is needed and a long outage never floods users. Atomic claim prevents duplicates across API instances. Push failure never touches the notification. Trade-off: up to about 15 s latency.
3. **Privacy-safe payload.** Title `FlowLedger`; body is a fixed non-financial label per notification type; data is `{notificationId, url, unreadCount}`. No amounts, counterparties, merchants or accounts. `tag = notificationId`.
4. **Click target computed server-side** by a pure `notificationTargetPath` helper in the api `push` module (shared stays schemas-only), ported from the web `notificationTarget`. Only relative `/`-prefixed paths are sent; the service worker re-validates.
5. **Subscription lifecycle.** Upsert by unique `endpoint`, re-bound to the current user (a shared browser re-subscribing after another login moves the device). Logout in the web unsubscribes and calls DELETE (own rows only). 404/410 from the push service delete the row. `lastSuccessAt` updated on success.
6. **Service worker is hand-written**, covered by tests that load the real file into a fake worker scope; no workbox. If a focused FlowLedger client exists the SW posts a message instead of showing an OS notification (in-app already shows it) but still updates the badge. On iOS/iPadOS the notification is always shown, because WebKit revokes push permission when a push displays nothing.
7. **Category default (owner decision).** All notification types, opt-in per device, generic content. Alternative: per-category toggles.

8. **At-most-once delivery.** A notification is claimed (`pushedAt` set) before it is sent, so a crash after the claim, a user with no subscriptions at that moment, or a push-service failure means no push for that notification; it is never retried. Notifications older than 10 minutes are never pushed. In-app notifications remain the source of truth.
9. **Endpoint allowlist and caps.** Subscription endpoints must be https on a known push service host (FCM, Mozilla, Apple, Windows) so the server cannot be made to call arbitrary hosts; sends time out after 10 s. A user keeps at most 10 subscriptions (oldest dropped on insert). Logout is cookie-authenticated and carries this device's push endpoint (optional, allowlist-validated, ignored if it fails validation so logout never fails); the server deletes only that endpoint, scoped to the session's user, so it works with an expired access token, leaves the user's other devices subscribed, and cannot remove another user's subscription. With no endpoint nothing push-related is deleted.

## Compatibility matrix (from knowledge, unverified against current vendor docs)

| Platform | Web Push | App badge | Notes |
|---|---|---|---|
| Chrome / Edge desktop | Yes | Installed PWA only | |
| Chrome Android | Yes | Installed PWA (launcher dot, count device-dependent) | |
| Firefox desktop / Android | Yes | No | Honest "badge unsupported" |
| Safari macOS 16+ | Yes | Dock badge for Web Apps added to Dock | |
| iOS / iPadOS 16.4+ Safari tab | No | No | Show "install to Home Screen" |
| iOS / iPadOS 16.4+ Home Screen PWA | Yes (standalone manifest) | Yes | Permission must be requested from a user gesture |

## Risks

- Latency up to the poll interval; documented, tunable constant.
- Push services may drop messages; in-app notifications remain the source of truth, and the badge resyncs from the unread count when the app opens.
