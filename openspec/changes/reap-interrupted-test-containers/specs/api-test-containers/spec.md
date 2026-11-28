## ADDED Requirements

### Requirement: Test database container removes itself
The Postgres container started by `startTestDatabase()` SHALL be created with Docker `AutoRemove` and SHALL exit on its own no later than 30 minutes after start, so that a container whose test process was killed is removed together with its anonymous volume even when the testcontainers reaper is unavailable.

#### Scenario: Reaper unavailable and process killed
- **WHEN** the test process is SIGKILLed after the container is up and no Ryuk container exists
- **THEN** the container and its anonymous volume are gone from the Docker host within the lifetime cap plus 1 minute

#### Scenario: Normal run
- **WHEN** an integration file finishes normally
- **THEN** `stopTestDatabase()` removes the container and its volume immediately

### Requirement: Reaper stays enabled
The repository, its docs and the documented VM setup SHALL NOT set `TESTCONTAINERS_RYUK_DISABLED`, and interrupted runs (SIGINT, SIGTERM, SIGKILL) with a live Ryuk SHALL leave no testcontainers container or volume within 2 minutes.

#### Scenario: SIGKILL with Ryuk
- **WHEN** the vitest process tree of an integration file is SIGKILLed after Postgres is up
- **THEN** within 2 minutes the Docker host lists zero testcontainers containers and zero volumes

### Requirement: Host cleanup is optional and conservative
Any host-level cleanup SHALL live outside the repository, SHALL list by default, SHALL remove only containers labelled `org.testcontainers=true` that are older than 3 hours, are not a running Ryuk and, if running, have no running Ryuk with the same `org.testcontainers.session-id`, SHALL use `docker rm -v` on selected ids only, SHALL NOT prune volumes, networks, images or containers, and SHALL NOT run as a recurring job without the owner's explicit approval.

#### Scenario: Unrelated workload untouched
- **WHEN** a container has no `org.testcontainers=true` label, whatever its state or age
- **THEN** the cleanup neither lists nor removes it

#### Scenario: Default is read-only
- **WHEN** the cleanup runs without the apply flag
- **THEN** it prints what it would remove and removes nothing

### Requirement: Leftovers are documented
`docs/TESTING.md` SHALL describe the lifetime cap, that Ryuk must stay enabled, and a read-only command that lists leftover testcontainers containers and volumes.

#### Scenario: Listing leftovers
- **WHEN** a developer runs the documented listing command
- **THEN** it prints each `org.testcontainers=true` container with its state and session id, and each volume, and changes nothing
