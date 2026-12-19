# Testing

---

## Stack

| Concern | Tool |
|---|---|
| Test runner (all workspaces) | [Vitest](https://vitest.dev) |
| Coverage | `@vitest/coverage-v8` |
| API route integration | `supertest` against the exported Express `app` (see `apps/api/src/app.ts`) |
| API integration DB | `@testcontainers/postgresql` — a real, ephemeral Postgres container, migrated with Prisma before the suite runs |
| API service unit tests | `vitest-mock-extended`'s `mockDeep<PrismaClient>()` — no real database |
| Web component/hook tests | `@testing-library/react` + `@testing-library/user-event`, `jsdom` environment |
| Web API mocking | `msw` (Mock Service Worker) — intercepts the `fetch` calls made by `services/api.client.ts`, so components and hooks are tested exactly as they call the real client functions |

Vitest is used identically in `apps/api`, `apps/web`, and `packages/shared` — one runner, one config shape, one `describe`/`it`/`expect` API everywhere. Only the `environment` (`node` vs `jsdom`) and the mocking layer (Prisma vs `fetch`) differ per workspace.

API tests never read `.env`: `config/env.ts` skips dotenv under Vitest and `apps/api/vitest.config.ts` (`test.env`) supplies fake values for the required variables (database, JWT, Google, web URL).

---

## Directory architecture

Tests live next to the code they cover, mirroring the source tree at every level:

```
<any-folder-of-testable-files>/
  <file>.ts
  tests/
    <file>.test.ts       one test file per source file, same base name
```

This applies to every `controllers/`, `services/`, `utils/`, `hooks/`, and `components/` folder in the repo — e.g.:

```
apps/api/src/modules/transactions/services/create.service.ts
apps/api/src/modules/transactions/services/tests/create.service.test.ts

apps/web/src/pages/Debts/hooks/useDebtSettlementWorkflow.ts
apps/web/src/pages/Debts/hooks/tests/useDebtSettlementWorkflow.test.ts

packages/shared/src/schemas/transactions.ts
packages/shared/src/schemas/tests/transactions.test.ts
```

**Module-level tests** — those that don't correspond to a single source file, such as an API module's full route-wiring integration test (`debts.routes.test.ts`, exercising `debts.routes.ts` end to end through every controller/service/middleware it wires together) — live in a `tests/` folder at the module's root, not inside `controllers/tests/` or `services/tests/`:

```
apps/api/src/modules/debts/tests/debts.routes.test.ts
```

**Cross-module integration and end-to-end tests** live under a top-level `src/tests/` in each app, split by scope:

```
apps/api/src/tests/integration/   real Postgres via testcontainers; exercises 2+ modules
                                    together through the actual HTTP layer (e.g. creating
                                    a shared expense and confirming the resulting debt and
                                    notification records)
apps/api/src/tests/e2e/           full request-response flows a real client would make —
                                    register → login → create data → read it back —
                                    against the same testcontainers Postgres
apps/api/src/tests/helpers/       shared test infrastructure (not tests themselves):
                                    prismaMock.ts, testDatabase.ts, authTestUser.ts

apps/web/src/tests/integration/   multiple components/hooks/pages rendered together against
                                    a shared msw server and a real React Query cache — e.g. a
                                    page's data-fetch → render → user interaction → refetch cycle
apps/web/src/tests/e2e/           full user flows across routes with `MemoryRouter` (login →
                                    protected route → sign out); still jsdom, not a real browser —
                                    there is no browser automation tool in this stack
apps/web/src/tests/mocks/         msw request handlers and server setup (not tests themselves)
apps/web/src/tests/utils/         `renderWithProviders()` and other test-only render helpers
```

`packages/shared` has no controllers/services/hooks/components — only `schemas/tests/` and (if it grows non-trivial logic) `utils/tests/` apply there.

**One file, one concern.** A test file covers exactly one source file (or, for module-root/integration/e2e tests, exactly one flow). If a source file's test starts accumulating unrelated scenarios, that's a signal the source file itself is doing too much — split the source file, not just the test.

---

## Coverage thresholds

Configured per-workspace in each `vitest.config.ts`'s `test.coverage.thresholds`, keyed by glob so different layers get different bars:

| Layer | Threshold | Why |
|---|---|---|
| `utils/` (every workspace) | ~90–95% (statements/branches/functions/lines) | Pure business logic and financial calculations — the highest-risk, highest-value code to have wrong |
| `services/` (`apps/api`), `hooks/` (`apps/web`) | ~85–90% | Business logic, but with more external dependencies (DB, React lifecycle) that make some branches expensive to cover |
| `controllers/`, `<domain>.routes.ts` | No enforced minimum | Thin wiring, covered incidentally by route integration tests — not worth chasing a number |
| `components/` (`apps/web`) | No enforced minimum | Covered incidentally by integration/e2e tests and targeted interaction tests; JSX branch coverage on presentational code is low signal |

**Excluded from coverage entirely** (not just a lower threshold — not counted at all):
- `*.types.ts` and any `types/` folder
- Static config/constants (`constants/`, `packages/shared/src/constants/`, `apps/api/src/config/env.ts`)
- Bootstrap files with no branching logic of their own: `apps/api/src/server.ts`, `apps/api/src/app.ts`, `apps/web/src/main.tsx`
- Barrel/re-export files (`index.ts` that only re-exports)
- Everything under any `tests/` folder itself

---

## How to run

```bash
npm run test                        # run every workspace's suite once (root orchestrator)
npm run test -w apps/api            # one workspace only
npm run test -w apps/web
npm run test -w packages/shared

npm run test:watch -w apps/api      # watch mode, any workspace

npm run test:coverage               # coverage report for every workspace
npm run test:coverage -w apps/api   # coverage for one workspace — writes apps/api/coverage/
```

`apps/api` integration/e2e tests (anything under `src/tests/integration/` or `src/tests/e2e/`) require a reachable Docker daemon (see [Running Docker-backed API tests](#running-docker-backed-api-tests); testcontainers pulls and starts a real `postgres` image per suite run). Unit tests (`services/tests/`, `utils/tests/`, `controllers/tests/`) never touch Docker or a real database — they run everywhere `npm test` runs, including CI without a database service.

New `apps/api` mounts that handle user data must add rows to `apps/api/src/tests/integration/financialIsolation.integration.test.ts`: an anonymous 401 row, plus cross-user read/update/delete rows for each record family the mount exposes.

## CI coverage matrix

CI is split across `.github/workflows/ci.yml` (jobs below plus the `gate` aggregate) and `pr-checks.yml` (`docs`, `responsive`). Everything runs on GitHub-hosted runners for PRs and for pushes to `main`. In `apps/api`, `npm run test:docker` runs the Docker-backed files (`*.routes.test.ts`, `src/tests/integration`, `src/tests/e2e`) and `npm run test:unit` runs everything else; CI shards the former in two.

| Area | CI job |
| --- | --- |
| Lint, typecheck of shared, API and web | `static` |
| Build of shared, API and web | `build` |
| Shared schemas, API services and utils, web components and hooks, database QA scripts | `unit` |
| Auth, ownership and financial isolation, settlements and shared expenses, multi-currency, time zone, imports, `/v1`, MCP, notifications (real Postgres) | `integration` |
| Prisma migrations: clean deploy, schema drift, upgrade from the base revision | `migrations` |
| Responsive and overflow | `responsive` |
| Docs links, workflow policy, script tests, deploy-script test, OpenSpec | `docs` |
| Production dependency advisories (high and above) | `security` (advisory) |

Deliberate exclusions: coverage thresholds are not enforced in CI; real Syncfy, Google OAuth, market-data and web-push calls (contract fixtures cover them); production or staging data and data-bearing upgrade tests (the upgrade path uses an empty database); a full browser end-to-end suite against a running stack; non-Linux runners and other Node versions; secret scanning and CodeQL beyond GitHub's repository settings. The `security` audit is advisory (`continue-on-error`) until the production-dependency baseline is clean.

Failure and cancellation handling: `gate` fails on any non-success dependency. The production poller refuses a commit when any check run on it is not `success`, `skipped` or `neutral`, so a failed or cancelled job on the `main` push blocks the deploy; re-run the workflow on that commit to recover.

## Running Docker-backed API tests

The Docker-backed `apps/api` suites (module route tests, `src/tests/integration/`, `src/tests/e2e/`) need a reachable Docker daemon. Vitest and Node run on the host as usual; Testcontainers starts Postgres on the daemon, which can be local or remote. A remote engine needs no Node and no copy of the repository, so tests are never run inside it.

For a local Docker daemon nothing else is needed. For a remote or non-default daemon, export both variables in the same shell that runs the tests (a new terminal tab does not inherit them):

```bash
export DOCKER_HOST=tcp://<docker-host>:2375
export TESTCONTAINERS_HOST_OVERRIDE=<docker-host>
npm run build -w packages/shared
npm run test -w apps/api
echo $?                             # expect: 0
```

**What a pass looks like.** The `Test Files` line must show no failed files, and the Docker-backed suites must actually have run. Do not judge by the `Tests` line alone: when a `beforeAll` hook fails, Vitest reports the file as failed but counts its tests as skipped, so `Tests` can show zero failures. A run with hundreds of skipped tests, failed files, or `Could not find a working container runtime strategy` means Docker was not reached; it is not a pass. A handful of intentionally skipped tests is normal. Exact totals change as suites are added, so do not compare against a fixed number. To confirm reachability mid-run, from another shell, list containers (`docker ps`, or `curl -s http://<docker-host>:2375/containers/json` for a remote engine); expect a `postgres:16-alpine` container and a Ryuk container.

**Troubleshooting**

- `Could not find a working container runtime strategy`: the two variables are not exported in this shell, or the daemon is not running or reachable. Re-export, check the daemon (`docker info`, or `curl -s http://<docker-host>:2375/_ping` which answers `OK`), and rerun.
- `apps/api` caps Vitest at `maxWorkers: 2`; more workers can starve a small Docker host and trip the 5s test / 10s hook timeouts.
- `src/tests/helpers/loopback.setup.ts` points supertest at the address the server actually bound; on macOS, supertest's hardcoded `127.0.0.1` can reach an unrelated local process instead of the app (wrong 401/404, `socket hang up`).
- Timeouts on a Docker-backed file: heavy parallel container startup can be slow on a small host. Rerun that one file alone (`npm run test -w apps/api -- <path>`) to diagnose. If it fails again, treat it as a real failure.

**Cleanup.** Testcontainers' Ryuk container removes test containers when the run ends, and Ryuk must stay enabled (never set `TESTCONTAINERS_RYUK_DISABLED` in repository files, docs or persistent configuration; a one-off drill may set it for a single command). Ryuk is shared by concurrent runs of the same user and only reaps after its last client disconnects, so it is not the only line of defense: `startTestDatabase()` also creates Postgres with Docker `AutoRemove` and starts it under `timeout -s INT 3600`, so a container whose owner died or lost its Ryuk exits within 60 minutes (SIGINT is a Postgres fast shutdown, so open sessions do not delay it) and Docker removes it together with its volume. A container left in the `created` state (start interrupted) never runs its entrypoint, so only Ryuk removes it; the listing below shows its state. Nothing in the repository removes any other container. To list leftovers (read-only):

```bash
docker ps -a --filter label=org.testcontainers=true --format '{{.ID}} {{.Image}} {{.State}}'
docker volume ls
```

Only stop or remove containers that belong to this test run, and never touch other workloads on a shared Docker host.

---

## Writing a test

### API service unit test — mocked Prisma (`vitest-mock-extended`)

```ts
// apps/api/src/modules/transactions/services/tests/create.service.test.ts
import { describe, expect, it } from "vitest";
import { mockPrisma, resetPrismaMock } from "../../../../tests/helpers/prismaMock.js";
import { createTransaction } from "../create.service.js";

describe("createTransaction", () => {
  beforeEach(() => resetPrismaMock());

  it("creates an expense transaction scoped to the owning user", async () => {
    mockPrisma.transaction.create.mockResolvedValue(/* ... */);

    const result = await createTransaction("user-1", { /* ... */ });

    expect(mockPrisma.transaction.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: "user-1" }) })
    );
  });
});
```

`mockPrisma` is a `mockDeep<PrismaClient>()` singleton shared by every service test; `resetPrismaMock()` (calls `mockReset`) runs in a `beforeEach` so tests never leak mock state into each other. Service files import the real `prisma` singleton from `src/db/prisma.ts` — tests never mock that module directly; instead `src/db/prisma.ts` itself is swapped for the mock via Vitest's `vi.mock`, done once inside the helper so individual test files never repeat the wiring.

### API route integration test — supertest against a real Postgres

```ts
// apps/api/src/modules/debts/tests/debts.routes.test.ts
import request from "supertest";
import type { Express } from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestDatabase, stopTestDatabase } from "../../../tests/helpers/testDatabase.js";
import { createAuthedUser } from "../../../tests/helpers/authTestUser.js";

let app: Express;

describe("GET /debts", () => {
  beforeAll(async () => {
    // app.js constructs the real PrismaClient at import time, which reads
    // DATABASE_URL at construction (not lazily on first query) — so app.js
    // must be dynamically imported *after* startTestDatabase() points
    // DATABASE_URL at the container, never statically imported at the top
    // of the file.
    await startTestDatabase();
    ({ app } = await import("../../../app.js"));
  });
  afterAll(async () => {
    await stopTestDatabase();
  });

  it("returns only the requesting user's debt participants", async () => {
    const { token } = await createAuthedUser(app);

    const response = await request(app)
      .get("/debts")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
  });
});
```

### Web component test — Testing Library + msw

```tsx
// apps/web/src/pages/Debts/components/tests/DebtSummaryCard.test.tsx
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { DebtSummaryCard } from "../DebtSummaryCard";

describe("DebtSummaryCard", () => {
  it("shows the net balance with a positive-owed styling", () => {
    renderWithProviders(<DebtSummaryCard balance={42.5} />);
    expect(screen.getByText(/42\.50/)).toBeInTheDocument();
  });
});
```

`renderWithProviders()` wraps `QueryClientProvider` + `MemoryRouter` (and `AuthProvider`/`ThemeProvider` when the tree under test needs them) so component tests never hand-roll the provider stack. The global msw server (`src/tests/mocks/server.ts`) is started once in `src/tests/setup.ts` (Vitest `setupFiles`); individual tests call `server.use(...)` to override a handler for one scenario, and `afterEach` (also in `setup.ts`) resets to the default handlers.

---

## Responsive regression suite (Playwright)

`apps/web/responsive/` holds an app-wide layout suite. It is a deliberate exception to the sibling `tests/` folder rule: it exercises the whole built app rather than one source file, so it lives in its own top-level folder. A real Chromium loads the **built** web app (`vite build` + `vite preview` on port 4789, API origin `https://api.fixture.test`) and every API call is answered by `page.route` from deterministic fixtures (`responsive/fixtures/`). No database, no real API, no production data. Fixtures deliberately use long names, unbroken strings, huge amounts, pending settlement requests in both directions and reversals in every status.

```bash
npm run test:responsive -w @flowledger/web                      # whole suite (builds first, ~5 min, one worker)
npm run test:responsive -w @flowledger/web -- --grep "debts.*@375"   # subset
npx playwright install chromium                                  # once per machine
```

Every route of `routeInventory.ts` (and every interactive state of `scenarios.ts`) is opened at 320, 375, 390, 768 and 1280 px wide and fails when:

- the document scrolls horizontally (`scrollWidth > clientWidth + 1`);
- a visible link, button, input, select, textarea, `[role=button]` or focusable element lies partly outside the viewport, unless it sits inside an allowlisted scroll container (controls fully off-screen, such as a closed drawer, are ignored);
- an allowlisted scroll container itself is wider than the viewport;
- the page throws an uncaught error, or requests an API endpoint no fixture answers (so fixtures cannot silently rot).

A failure prints the route, variant, viewport and an element descriptor (tag, role, test id, classes, text, rect); a screenshot and the HTML report land in `apps/web/responsive/test-results/` and `report/` (uploaded as a CI artifact).

**Adding a route:** add its path to `routeInventory.ts` with concrete fixture URLs. The unit test `src/tests/responsiveRouteInventory.test.ts` parses `src/main.tsx` and fails when a router path is missing from (or stale in) the inventory.

**Adding fixtures:** extend `fixtures/data.ts` (data) and `fixtures/api.ts` (endpoint table). An unmatched request fails the run with `UNMATCHED API REQUEST`. Variants: `populated`, `empty`, `loading` (list endpoints never answer).

**Adding an interactive state:** add a `Scenario` to `scenarios.ts` (opens a dialog, expands a form, opens a menu), audited at every viewport.

**Exceptions:** intentional horizontal scroll containers live in one list, `responsive/allowlist.ts` (selector plus reason): containers carrying a `data-testid="scroll-x-*"` (underline tab strip, search chips, code blocks), the code editor, charts. Every control inside such a container must still be reachable by scrolling it into view. The suite also fails when a money amount wraps mid-token. Add an entry only for deliberate scrolling, never to silence a layout bug.

CI: `.github/workflows/pr-checks.yml` runs this on every pull request to `razs_ai` or `main` on a GitHub-hosted `ubuntu-24.04` runner (never a self-hosted runner), with the web typecheck and the inventory unit test. The same workflow has a separate lightweight `docs` job (no install, no build) that runs `npm run docs:check` (`node scripts/check-docs.mjs`) and `openspec validate --all`.

---

## Regression tests for bug fixes

Mandatory policy. Every bug fix ships with a regression test that reproduces the original failure and fails before the fix whenever technically feasible, and that stays in the suite so the defect cannot silently return.

- Reproduce first: write the failing test against the unfixed code, confirm it fails for the reported reason, then fix and confirm it passes.
- Test externally observable behavior and invariants (HTTP responses, persisted state, rendered output, totals that must balance), not implementation details such as private calls or internal structure.
- Typical regressions that need one: mobile horizontal overflow (responsive suite), duplicate settlement processing (idempotency), incorrect authorization (cross-user access), transaction and settlement data integrity (atomicity, balances), notification navigation (link targets), API contract regressions (REST `/v1` and MCP response shape and parity).
- Frontend changes include responsive and overflow verification at appropriate viewports (320/375 px and desktop); a new route is added to the responsive route inventory.
- Choose the layer that can express the failure: unit test for pure logic, integration test for cross-module flows and authorization, responsive suite for layout.
- An exception (a failure that cannot be reproduced in automation) needs explicit owner approval, recorded in the task tracker, and the PR states how the fix was verified instead.

## What is intentionally not tested

- Live third-party HTTP: `apps/api/src/tests/helpers/network.setup.ts` (a Vitest setup file) replaces global `fetch` in every API test. Loopback passes through, the Frankfurter and Binance endpoints return small canned data, and any other host rejects with an error naming it, so a new test cannot silently reach the network. A test can still replace `fetch`, but only inside the test or a `beforeEach`: the guard is put back around every test, so a stub made in `beforeAll` or at module scope is lost. Extend the canned data there when a test needs more.
- Real bank/OAuth/exchange-rate provider APIs (Syncfy, Google, Binance, Frankfurter) — provider `*.client.ts` files are tested against recorded/mocked HTTP responses, never the live third-party service
- Visual regression / screenshot testing — the responsive suite below asserts layout geometry only, never pixels
- Real browser automation beyond the responsive suite — web e2e tests run in `jsdom` via `MemoryRouter`; Playwright is used only for the responsive layout suite
- Load/performance testing
