# Browser push notifications

Opt-in Web Push delivery of existing in-app [notifications](README.md). Module: `apps/api/src/modules/push/`. Behavior is specified in `openspec/specs/browser-push-notifications/spec.md`.

## Availability

Push is optional. It is enabled only when all of `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` are set (the subject is a `mailto:` or https URL; generate keys with `npx web-push generate-vapid-keys`). `GET /push/config` returns `{ enabled, publicKey }`; without all three variables it returns `enabled: false`, no public key, and no push is ever sent. The Profile toggle then reports push as unavailable.

## Subscriptions

- One `PushSubscription` per device endpoint, created only by an explicit authenticated request and bound to the requesting user. Posting the same endpoint again updates it; an endpoint posted by another user is re-bound to that user.
- The endpoint must be https on an allowed push-service host (IP literals and localhost are rejected).
- A user keeps at most 10 devices: subscribing an 11th deletes the oldest in the same transaction.
- Logging out removes only the current device's subscription (the client sends its endpoint). Other devices stay subscribed, and an endpoint owned by another user is left untouched.
- Deleting an endpoint owned by someone else removes nothing and looks the same as an unknown endpoint.

## Delivery

- Each eligible unread notification is pushed at most once per subscription, after the notification transaction commits, by a dispatcher that ticks every 15 seconds and never overlaps itself.
- Only notifications created within the last 10 minutes are eligible; older, never-pushed notifications are not pushed later. A notification claimed before a crash, or created while the user had no subscription, is not pushed later (at-most-once delivery).
- The payload is generic and privacy-safe: title "FlowLedger", a fixed per-type body, `tag` equal to the notification id, a relative `url` and the user's unread count. It never contains amounts, counterparty names, merchants or account details. Push covers every notification type.
- A push failure never affects the notification row (apart from its push marker) or the request that created it. A 404 or 410 answer from the push service deletes that subscription.

## Click-through and badge

- The service worker shows the notification, updates the app badge from `unreadCount` when the Badging API is available, and on click focuses or opens the same-origin relative target (for example `/debts?tab=pending`). A non-relative target is ignored and `/` is opened instead.
- When a focused FlowLedger window exists, no OS notification is shown and the window is messaged instead.
- The web app mirrors the in-app unread count in the app badge when supported and clears it at zero.
- On mobile the bell opens the full-page `/notifications` view.

## Profile toggle

The Profile "Browser notifications" toggle requests permission only from a user click and reports one of: unavailable on the server, unsupported browser, install-to-Home-Screen required (iOS), permission blocked, off, or enabled. Disabling unsubscribes this device only, independent of in-app notifications. The browser support matrix is in the archived `browser-push-notifications` design under `openspec/changes/archive/`.
