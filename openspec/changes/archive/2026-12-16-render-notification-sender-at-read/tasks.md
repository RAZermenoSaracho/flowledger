## 1. Schema
- [x] 1.1 Add `Notification.senderUserId` with relation and migration `notification_sender_user`

## 2. Implementation
- [x] 2.1 Persist `senderUserId` in `createNotifications`; use `{sender}` at the eight send sites
- [x] 2.2 Render sender labels in `listNotifications` and `markNotificationRead` with one batched query
- [x] 2.3 Tests: read, update and create service units; integration test that a username-only switch is reflected in the listed notification

## 3. Docs and verification
- [x] 3.1 Update `docs/domains/notifications/README.md`
- [x] 3.2 typecheck, lint, module and integration tests, docs:check, `openspec validate --all --strict`
