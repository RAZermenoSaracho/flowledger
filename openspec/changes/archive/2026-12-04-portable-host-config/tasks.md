## 1. Web allowed hosts

- [x] 1.1 Add `parseAllowedHosts` in `apps/web/src/utils/allowedHosts.ts` and use it for both `server.allowedHosts` and `preview.allowedHosts` from `env.WEB_ALLOWED_HOSTS` in `apps/web/vite.config.ts`. Verify: `npm run typecheck -w @flowledger/web`.
- [x] 1.2 Unit test (`apps/web/src/utils/tests/allowedHosts.test.ts`): unset, empty, whitespace, trailing comma, multiple hosts, dedupe and case, leading-dot form, and each malformed or wildcard class rejected. Verify: `npm run test -w @flowledger/web`.
- [x] 1.3 Local check: with `WEB_ALLOWED_HOSTS=app.example.com`, `vite preview` answers 200 for `Host: app.example.com` and 403 for another host; unset serves localhost only.

## 2. Config examples and docs

- [x] 2.1 `.env.example`: comment out `REFRESH_TOKEN_COOKIE_DOMAIN` with `.example.com`; add commented `WEB_ALLOWED_HOSTS`. Verify: API starts with the variable unset.
- [x] 2.2 `docs/development/README.md` env table: add `WEB_ALLOWED_HOSTS`, `QA_BASE_URL`, `QA_DB_NAME`, `QA_VIEWER_USERNAME`.
- [x] 2.3 `docs/development/manual-qa/debts-ui.md`: replace the private database name with `QA_DB_NAME` and document the variables.

## 3. QA script

- [x] 3.1 Extract `readQaConfig` and `assertQaTarget` to `database/qa/qaTarget.ts`; make `debtsUiQa.ts` use them and remove the hardcoded URL, database name and `razs` username. Verify: `npx tsx database/qa/debtsUiQa.ts status` with no variables aborts naming them.
- [x] 3.2 Test the guard (`database/qa/tests/qaTarget.test.ts`): missing vars, remote host, db mismatch, production-looking name, valid local target. Wired as `npm run test:qa` (`vitest run --root database`) inside `npm run test`. Verify: test passes and fails when the guard is weakened.

## 4. Spec and sweep

- [x] 4.1 Apply the `mcp-oauth` and `portable-configuration` deltas via archive/sync.
- [x] 4.2 Verify the sweep is empty: `git grep -nE 'razs\.dev|flowledger_staging|/Users/razs' -- . ':!openspec/changes/archive'` (excluding files owned by #208/#209/#211 if still pending).
- [x] 4.3 `npm run typecheck`, `npm run lint`, `npm run test`.

## 5. Rollout (owner)

- [x] 5.1 Complete "Operator actions before deploy" in design.md on production and staging before deploying; confirm 200/403 checks. Verified: staging and production `WEB_ALLOWED_HOSTS` set by the owner; after the release (266331bb) production :5173 answers 200 for its host and 403 for foreign and staging hosts, staging :5174 the reverse.
