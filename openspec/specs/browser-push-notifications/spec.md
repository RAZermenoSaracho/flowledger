# browser-push-notifications Specification

## Purpose
Opt-in Web Push delivery of existing notifications: subscription lifecycle, generic privacy-safe payload, click targets and badge behavior.

## Requirements

### Requirement: Push availability is configuration-driven
The system SHALL expose push configuration at `GET /push/config` returning `{ enabled, publicKey }`, and SHALL treat push as disabled when any of `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` is absent.

#### Scenario: VAPID keys absent
- **WHEN** a user requests `/push/config` and VAPID is not configured
- **THEN** the response has `enabled: false` and no public key, and no push is ever sent

#### Scenario: VAPID keys present
- **WHEN** a user requests `/push/config` and VAPID is configured
- **THEN** the response has `enabled: true` and the public key

### Requirement: Per-device opt-in subscription
The system SHALL store one `PushSubscription` per device endpoint, created only by an explicit authenticated request, and SHALL bind it to the requesting user.

#### Scenario: Subscribe
- **WHEN** an authenticated user posts a valid subscription
- **THEN** it is stored for that user, and posting the same endpoint again updates it without creating a duplicate

#### Scenario: Endpoint re-bound to the current user
- **WHEN** user B posts an endpoint currently owned by user A
- **THEN** the endpoint belongs to user B and user A no longer receives pushes on it

#### Scenario: Unsubscribe own device
- **WHEN** a user deletes their own endpoint
- **THEN** the subscription is removed

#### Scenario: Endpoint must be a known push service
- **WHEN** a user posts or deletes an endpoint that is not https on an allowed push service host (including IP literals and localhost)
- **THEN** the request is rejected with a validation error

#### Scenario: Subscription cap
- **WHEN** a user subscribes an 11th device
- **THEN** their oldest subscription is deleted in the same transaction

#### Scenario: Logout removes only this device
- **WHEN** a user logs out sending this device's push endpoint
- **THEN** that subscription is deleted for the session's user, the user's other devices stay subscribed, and an endpoint owned by another user is left untouched

#### Scenario: Cannot delete another user's subscription
- **WHEN** a user deletes an endpoint owned by someone else
- **THEN** nothing is removed and the response is indistinguishable from an unknown endpoint

### Requirement: Privacy-safe, deduplicated delivery
The system SHALL push each eligible unread notification at most once per subscription, after the notification transaction has committed, with a generic payload that contains no amounts, counterparty names, merchants or account details.

#### Scenario: New notification is pushed once
- **WHEN** a notification is created for a user with subscriptions
- **THEN** each subscription receives one push with title "FlowLedger", a fixed per-type body, `tag` equal to the notification id, a relative `url` and the user's unread count, and the notification is not pushed again

#### Scenario: Push failure does not affect the notification
- **WHEN** the push service rejects or errors
- **THEN** the notification row is unchanged apart from its push marker and no error reaches the creating request

#### Scenario: Expired subscription cleanup
- **WHEN** the push service answers 404 or 410
- **THEN** that subscription is deleted

#### Scenario: Delivery is at most once
- **WHEN** the process stops after a notification is claimed but before it is sent, or the user has no subscription at that moment
- **THEN** that notification is not pushed later

#### Scenario: Stale notifications are not pushed
- **WHEN** a notification is older than the delivery window and was never pushed
- **THEN** it is not pushed

### Requirement: Service worker click and badge behavior
The service worker SHALL show the notification, update the app badge from `unreadCount` when supported, focus or open the same-origin relative target on click, and ignore any non-relative target.

#### Scenario: Click opens target
- **WHEN** the user clicks a notification whose url is `/debts?tab=pending`
- **THEN** an existing FlowLedger window is focused and navigated there, or a new window is opened, and the SPA authenticates through its normal session refresh

#### Scenario: Unsafe url ignored
- **WHEN** the payload url is absolute or protocol-relative
- **THEN** the service worker opens `/` instead

#### Scenario: Focused app
- **WHEN** a focused FlowLedger window exists
- **THEN** no OS notification is shown and the window is messaged instead

### Requirement: Opt-in UI with honest status
The Profile preferences SHALL offer a "Browser notifications" toggle that requests permission only from a user click and reports one of: unavailable on the server, unsupported browser, install-to-Home-Screen required (iOS), permission blocked, off, or enabled. Disabling SHALL unsubscribe this device only, independent of in-app notifications.

#### Scenario: Enable from a click
- **WHEN** the user turns the toggle on and grants permission
- **THEN** the device subscribes and the status shows enabled

#### Scenario: Blocked permission
- **WHEN** the browser permission is denied
- **THEN** the toggle is disabled with an explanation

#### Scenario: Logout revokes
- **WHEN** the user logs out
- **THEN** this device's subscription is deleted server-side and unsubscribed locally

### Requirement: App badge mirrors unread count
The web app SHALL set the app badge to the in-app unread count when the Badging API is available, clear it at zero, and do nothing otherwise.

#### Scenario: Unsupported badging
- **WHEN** `navigator.setAppBadge` is unavailable
- **THEN** no error occurs and in-app behavior is unchanged
