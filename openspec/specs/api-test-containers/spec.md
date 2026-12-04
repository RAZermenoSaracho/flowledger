# api-test-containers Specification

## Purpose
Ensure the Postgres containers started by the API test harness remove themselves, with their volumes, even when the owning test process is interrupted or the Ryuk reaper is lost.

## Requirements

### Requirement: Test database container removes itself
The Postgres container started by `startTestDatabase()` SHALL be created with Docker `AutoRemove` and SHALL exit on its own no later than 60 minutes after start, so that a container whose test process was killed is removed together with its anonymous volume even when the testcontainers reaper is unavailable.

#### Scenario: Reaper unavailable and process killed
- **WHEN** the test process is SIGKILLed after the container is up and no Ryuk container exists
- **THEN** the container and its anonymous volume are gone from the Docker host within the lifetime cap plus 1 minute

#### Scenario: Normal run
- **WHEN** an integration file finishes normally
- **THEN** `stopTestDatabase()` removes the container and its volume immediately

### Requirement: Reaper stays enabled
The repository, its docs, persistent configuration and the documented VM setup SHALL NOT set `TESTCONTAINERS_RYUK_DISABLED` (a one-off manual drill may set it for a single command), and interrupted runs (SIGINT, SIGTERM, SIGKILL) with a live Ryuk and no other testcontainers client SHALL leave no testcontainers container or volume within 2 minutes. While other clients keep the shared Ryuk busy, the lifetime cap is what removes the container.

#### Scenario: SIGKILL with Ryuk
- **WHEN** the vitest process tree of an integration file is SIGKILLed after Postgres is up and no other client uses the Ryuk
- **THEN** within 2 minutes the Docker host lists zero testcontainers containers and zero volumes

### Requirement: Leftovers are documented
`docs/development/testing.md` SHALL describe the lifetime cap, that Ryuk must stay enabled, and a read-only command that lists leftover testcontainers containers and volumes.

#### Scenario: Listing leftovers
- **WHEN** a developer runs the documented listing command
- **THEN** it prints each `org.testcontainers=true` container with its state and session id, and each volume, and changes nothing
