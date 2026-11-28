## Why

Odoo #196: 34 Postgres testcontainers and 28 anonymous volumes (about 1.14 GB) accumulated on docker-test-vm between Nov 11 and Nov 23; five containers of one session were still running three days later. Re-measured on the VM (see `design.md`): Ryuk is enabled, reachable through the VM host override, and reaps the container and its anonymous volume within about 14 s after a normal run, SIGINT, SIGTERM and SIGKILL. So the leak is not a Ryuk misconfiguration. It happens when Ryuk disappears while the test process lives on; testcontainers 12.2.1 never notices or recreates it, and the harness has no second line of defense.

## What Changes

Fix the harness lifecycle in `startTestDatabase()` (`apps/api/src/tests/helpers/testDatabase.ts`) so the Postgres container removes itself, with no dependency on Ryuk:

- Create the container with Docker `HostConfig.AutoRemove = true`, so Docker removes the container and its anonymous volume as soon as it exits.
- Start Postgres under `timeout <N> docker-entrypoint.sh postgres` (entrypoint override, N = 30 minutes, well above the longest file, bounded by the 180 s start and 60 s stop hooks), so a container whose owner died exits by itself and is then auto-removed.
- Ryuk stays enabled and unchanged; it remains the fast path. `TESTCONTAINERS_RYUK_DISABLED` is not set anywhere and must not be.
- `docs/TESTING.md` documents the lifetime cap, the read-only leftover listing command (Engine API `curl`), and that Ryuk must stay enabled.

Optional, off by default, needs explicit owner approval before any recurring job exists: a host-level fallback on docker-test-vm, outside this repository, that only lists (default) or removes containers labelled `org.testcontainers=true`, older than 3 hours, with no running Ryuk of the same session; see `design.md`. It is not part of the required change.

Out of scope: a vitest `globalSetup` with a shared container, VM sizing (#193), Ryuk timeout tuning, any broad prune.

## Capabilities

### New Capabilities
- `api-test-containers`: lifecycle guarantees of the Postgres container started by API integration and e2e tests.

### Modified Capabilities

None.

## Impact

- Code: `apps/api/src/tests/helpers/testDatabase.ts` and its test under `apps/api/src/tests/helpers/tests/`.
- Docs: `docs/TESTING.md`.
- No application, API, schema, frontend or VM change. The optional sweep is a separate, owner-approved step.
