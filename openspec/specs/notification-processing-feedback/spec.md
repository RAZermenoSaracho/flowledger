# notification-processing-feedback Specification

## Purpose
Tells users the outcome of notification model processing runs, with per-model settings, without duplicate or flooding notifications.

## Requirements

### Requirement: Per-model outcome settings
Each notification model SHALL have `notifyOnSuccess` (default false), `notifyOnFailure` (default true) and `notifyOnSkip` (default false), editable by its owner in the web form, REST and MCP, and SHALL NOT publish them to the library.

#### Scenario: Existing model
- **WHEN** the migration has run
- **THEN** every existing model notifies on failure only

#### Scenario: Installed from the library
- **WHEN** a user installs a public model
- **THEN** the copy has the default settings

### Requirement: Outcome notification
When a run reaches `completed`, `failed` or `skipped` and the matching setting is on, the system SHALL create one in-app notification for the model owner that links to that run's log entry and contains no notification text, run reason or amount. A failure to create it SHALL NOT change the run.

#### Scenario: Failed run
- **WHEN** a run ends `failed`, including through `worker_lost`
- **THEN** the owner gets a failure notification that opens that run

#### Scenario: Skipped run with default settings
- **WHEN** a run ends `skipped`
- **THEN** no notification is created

#### Scenario: Message matching no rule
- **WHEN** a run ends `skipped` because no rule matches the message
- **THEN** it is listed in the logs whatever the settings

#### Scenario: Settings off
- **WHEN** all three settings are off
- **THEN** ingestion and processing behave as before

#### Scenario: Notification insert fails
- **WHEN** creating the notification raises an error
- **THEN** the run keeps its terminal status and reason

### Requirement: No duplicate or flooding notifications
The system SHALL create at most one outcome notification per run, and at most one failure notification per model per clock hour.

#### Scenario: Duplicate delivery
- **WHEN** the same notification is delivered twice and maps to one run
- **THEN** there is one outcome notification

#### Scenario: Broken script receiving a burst
- **WHEN** ten runs of one model fail within the same clock hour
- **THEN** the owner gets one failure notification

### Requirement: Link to the exact run
The Logs tab SHALL, when the URL names a run, show only that run of the owned model, offer a way back to all logs, and say when the run is no longer available.

#### Scenario: Expired run
- **WHEN** the run was removed by retention or belongs to another user
- **THEN** the tab says it is not available and shows nothing of it
