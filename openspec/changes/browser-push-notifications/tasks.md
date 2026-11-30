## 1. Shared
- [ ] 1.1 Zod schemas for push config and subscribe/unsubscribe bodies, plus `notificationTargetPath` and per-type push body labels, with tests

## 2. Database
- [ ] 2.1 `PushSubscription` model and `Notification.pushedAt` with an additive Prisma migration

## 3. API
- [ ] 3.1 VAPID env vars in `env.ts` and `.env.example`; add `web-push`
- [ ] 3.2 `push` module: services, controllers, routes (`/push/config`, `/push/subscriptions`), mounted behind `requireAuth`
- [ ] 3.3 Dispatcher (claim, send, cleanup 404/410) started from `server.ts`
- [ ] 3.4 Unit tests (mockDeep, web-push mocked), routes integration test incl. cross-user isolation and re-bind, dispatcher tests

## 4. Web
- [ ] 4.1 `public/sw.js` with pure logic module and tests
- [ ] 4.2 Push client, `usePushSubscription` hook, registration, logout revoke
- [ ] 4.3 Browser notifications section in Profile preferences with status states
- [ ] 4.4 App badge sync from unread count
- [ ] 4.5 Hook/component tests (msw)

## 5. Docs and verification
- [ ] 5.1 Document env vars, compatibility matrix and limits in docs
- [ ] 5.2 typecheck, lint, tests across workspaces
