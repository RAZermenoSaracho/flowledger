## Context

`startTestDatabase()` starts one `postgres:16-alpine` container per integration/e2e file (44 files; vitest 4 forks, `maxWorkers: 2`) with `new PostgreSqlContainer("postgres:16-alpine").start()` and no other options. testcontainers is 12.2.1. Its reaper (Ryuk `testcontainers/ryuk:0.14.0`, Docker `AutoRemove=true`) is shared by concurrent processes of the same OS user (file lock plus reuse of a running Ryuk) and removes everything labelled with its session id 10 s after the last client socket closes. docker-test-vm: Vagrant + VirtualBox, 2 GB, 2 vCPU, no live-restore.

## Evidence (this investigation, VM idle at start: 0 containers, 0 volumes)

Configuration:
- `TESTCONTAINERS_RYUK_DISABLED` is not set in repo files, docs, `CLAUDE.local.md`, `~/.testcontainers.properties` (absent) or the environment. Ryuk is enabled.
- Ryuk is reachable through `TESTCONTAINERS_HOST_OVERRIDE=192.168.56.20` (its mapped port 8080 is connected from the host in every run below).
- The Postgres image declares `VOLUME /var/lib/postgresql/data`, so every container gets one anonymous volume. testcontainers `stop()` defaults to `timeout: 0, removeVolumes: true`, and Ryuk removes containers with their volumes. Labels set on each container: `org.testcontainers=true`, `org.testcontainers.lang=node`, `org.testcontainers.session-id=<id>`, `org.testcontainers.version`.
- `withAutoRemove()` only changes the client's `stop()` default; the Docker flag `HostConfig.AutoRemove` is set only for Ryuk itself (`generic-container.js` line 57).

Measurements, one small file (`accountContributions.integration.test.ts`), polling `containers/json?all=1` and `/volumes` every ~4 s; "+Ns" is time after the signal:

| Scenario | Containers/volumes at signal | Gone after |
|---|---|---|
| Normal run (13.7 s) | Postgres removed by the test; Ryuk left | Ryuk gone at +14 s, 0 volumes |
| SIGINT to vitest tree | Postgres + Ryuk + 1 volume | +14 s, 0/0 |
| SIGKILL of the vitest tree | Postgres + Ryuk + 1 volume | +14 s, 0/0 |
| SIGTERM (forced stop) | Postgres + Ryuk + 1 volume | +12 s, 0/0 |
| Hook-timeout flag | not reproducible: the file pins `beforeAll(..., 180_000)` | n/a |

Earlier session (same VM, previous revision of this change): SIGKILL at other points, and a second run started while a first Ryuk was draining, all ended at 0/0.

Not reproducible: the Nov 11 to 23 leak. It needs Ryuk to be gone while the test process is alive, after which testcontainers only logs "Connection to Reaper closed" and never reconnects (`reaper.js`). Candidate triggers on a 2 GB VM: Ryuk OOM-killed or lost to a daemon hiccup mid-run (#193). Unproven; the kernel log of Nov 23 15:34 to 16:02 would confirm.

## Root cause

The harness depends on a single out-of-process reaper and has no independent bound on the container lifetime. When that reaper is lost mid-run (client does not notice), the Postgres container and its anonymous volume have no owner and nothing ever removes them. Ryuk configuration is not at fault.

## Decision: fix the lifecycle in the harness

1. **Docker `AutoRemove` + bounded lifetime (chosen).** Prototype on the VM with `TESTCONTAINERS_RYUK_DISABLED=true` (so no Ryuk at all): a PostgreSqlContainer subclass setting `this.hostConfig.AutoRemove = true` and entrypoint `["timeout","25","docker-entrypoint.sh","postgres"]`, test process SIGKILLed right after start. Container and volume were gone 25 s after start (0/0 at the next poll), with no reaper and no host job. Production value: N = 1800 s. `timeout` is a busybox applet in the alpine image, so no new dependency.
2. Why not just rely on Ryuk: it is already enabled and works whenever it is alive; the failure is its absence.
3. Why not afterAll or signal handlers: they do not run on SIGKILL or a crash.
4. Why not a recurring host sweep as the fix: it treats the symptom, needs a second system to maintain, and, being time-based, still leaves leftovers for hours. Kept only as an optional fallback.

Risks of option 1: a single test file running longer than N would lose its database mid-run (N is 1800 s against files that take seconds to minutes; the 180 s start and 60 s stop hooks bound the rest). Postgres started under `timeout` is not PID 1; `stop()` uses SIGKILL, so shutdown behaviour is unchanged. `HostConfig` is a protected field, so the change is a small subclass inside `testDatabase.ts`; if a later testcontainers release exposes the flag publicly, switch to that.

## Optional host fallback (not required, owner approval before enabling)

Outside this repo (`~/scripts/docker-test-vm`), only if the owner still wants a belt-and-braces check after option 1 ships. Selection rule, all must hold: label `org.testcontainers=true`; not a running Ryuk; `Created` older than 3 hours; if running, no running Ryuk with the same `org.testcontainers.session-id`. Removal via `docker rm -f -v <id>` only; never `prune` of any kind; lists by default and removes only with `--apply`; logs each removal. A recurring job (systemd timer) must not be installed or enabled without the owner's explicit approval; running the script manually in list mode is fine. Applying it to the running VM must not restart dockerd (a separate `vagrant provision --provision-with` step).

## Tracking

Keep #196 in Flowledger (project 56). Update its description with this root cause and the narrowed scope. No separate VM task is needed unless the owner approves the optional fallback.

## Open questions (owner)

- N = 30 minutes acceptable for the lifetime cap?
- Is the optional host fallback wanted at all, and as list-only?
- #193: check the VM kernel log for OOM kills around Nov 23 15:34 to 16:02 to confirm the trigger.
