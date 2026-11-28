## 1. Harness (apps/api)

- [ ] 1.1 In `apps/api/src/tests/helpers/testDatabase.ts`, start Postgres through a small `PostgreSqlContainer` subclass that sets `hostConfig.AutoRemove = true` and use `.withEntrypoint(["timeout", "<N>", "docker-entrypoint.sh", "postgres"])` with N = 1800 as a named constant. Keep Ryuk enabled and `stopTestDatabase()` unchanged.
- [ ] 1.2 Add a unit test next to the helper (`apps/api/src/tests/helpers/tests/`) asserting the container is created with AutoRemove and the lifetime entrypoint, without Docker.

## 2. Documentation

- [ ] 2.1 In `docs/TESTING.md` (Vagrant VM section), document the lifetime cap and AutoRemove, that Ryuk must stay enabled (`TESTCONTAINERS_RYUK_DISABLED` unset), and the read-only listing command (Engine API `curl` for `containers/json?all=1` filtered by label `org.testcontainers=true`, plus `/volumes`). State that nothing in the repository removes other containers.

## 3. Verification (record results in Odoo #196)

- [ ] 3.1 `npm run test -w apps/api` against the VM passes with duration comparable to a baseline taken the same way, and the VM then lists 0 containers and 0 volumes.
- [ ] 3.2 SIGKILL one integration file's process tree after Postgres is up: 0 containers and 0 volumes within 2 minutes.
- [ ] 3.3 Drill with `TESTCONTAINERS_RYUK_DISABLED=true` and a temporarily lowered N (test-only override): SIGKILL after start, container and volume gone at about N seconds.
- [ ] 3.4 Run two integration files in parallel (`maxWorkers: 2`) and confirm neither loses its database.

## 4. Optional, only with explicit owner approval

- [ ] 4.1 Host fallback script (list by default, `--apply` to remove) per the selection rule in `design.md`, kept in `~/scripts/docker-test-vm`. No timer or other recurring job is created or enabled until the owner approves it.
