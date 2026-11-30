## 1. Shared
- [x] 1.1 Zod schemas for push subscribe/unsubscribe bodies and config type, with tests

## 2. Database
- [x] 2.1 `PushSubscription` model and `Notification.pushedAt` with an additive Prisma migration

## 3. API
- [x] 3.1 VAPID env vars in `env.ts` and `.env.example`; add `web-push`
- [x] 3.2 `push` module: services, controllers, routes, and `notificationTargetPath`/body-label helper (api-only, since shared holds schemas only)
- [x] 3.3 Dispatcher (claim, send, cleanup 404/410) started from `server.ts`
- [x] 3.4 Unit tests (mockDeep, web-push mocked), routes integration test incl. cross-user isolation and re-bind, dispatcher tests

## 4. Web
- [x] 4.1 `public/sw.js`, tested by loading the real file against a fake service worker scope
- [x] 4.2 Push client, `usePushSubscription` hook, registration, logout revoke
- [x] 4.3 Browser notifications section in Profile preferences with status states
- [x] 4.4 App badge sync from unread count
- [x] 4.5 Hook/component tests (msw)

## 5. Docs and verification
- [x] 5.1 Document env vars, compatibility matrix and limits in docs
- [x] 5.2 typecheck, lint, tests across workspaces
