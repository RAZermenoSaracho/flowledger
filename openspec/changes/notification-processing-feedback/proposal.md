## Why

A notification model that skips or fails a run is silent: the outcome is only visible in the model's Logs tab, so transactions go missing unnoticed (Odoo #221).

## What Changes

- Each notification model gets three settings: notify on success (default off), on failure (default on), on skip (default off). Existing models get the same defaults.
- "Failure" is a run that ends `failed` (script error, invalid result, missing slot, rejected transaction, `internal_error`, `worker_lost`). "Skip" is a run that ends `skipped`, which is always intentional (script `skip`, no matching rule, model inactive).
- Delivery reuses the existing `Notification` table, so in-app list, unread badge and browser push work unchanged. Three new notification types.
- Flood control: at most one failure notification per model per clock hour, enforced by the existing `(userId, dedupeKey)` unique constraint. Success and skip are opt-in and are one per run.
- Opening one goes to the exact run: `/notification-models/:id?tab=logs&run=<runId>`.
- The text names the model and the outcome only. It never contains the notification text, the run reason or amounts.

## Decisions

- Three boolean columns on `NotificationModel`, not keys in `settings`: `settings` is script input and is published to the library. The flags are never published; installed copies get the defaults.
- One function, `notifyRunOutcome(runIds)`, called after a run is terminal: by the worker (after `processRun` and on `internal_error`) and by `failLostRuns`. It runs after the outcome is committed and only logs its own errors, so it can never change or mask a run's result. A crash between the two writes loses that one notification.
- A retried or duplicate delivery maps to the same run (existing ingest dedupe), so it cannot notify twice; success and skip also use `dedupeKey = run:<runId>`.
- Requests rejected at ingest (401, 404, 429, 503) create no run and no notification.

## Open owner choices (defaults applied)

1. Existing models start with failure notifications **on** (the approved decision; the older task text said off).
2. Failure throttle of one per model per hour. The alternative is one per failed run.
3. Skips default **off**.

## Non-goals

Retrying runs, email, per-user global preferences, new logging.

## Capabilities

### New Capabilities

- `notification-processing-feedback`: per-model outcome notifications with a link to the run.

### Modified Capabilities

## Impact

`database/` (schema and migration), `packages/shared` (notification types, model schemas), `apps/api` `notificationModels` services and worker, `push/utils/notificationPush.ts`, `apps/web` `ModelFormTab`, `useNotificationModelForm`, `NotificationLogsList`, `notificationTarget`, `notificationLabel`. REST `/notification-models` and MCP create/update take the three fields through the shared schemas; `/v1` has no model CRUD, only ingest, so it is unchanged. Depends on #135 (General block in the Form tab).

## Migration (described, not written)

Additive: `NotificationModel.notifyOnSuccess BOOLEAN NOT NULL DEFAULT false`, `notifyOnFailure ... DEFAULT true`, `notifyOnSkip ... DEFAULT false`; `ALTER TYPE "NotificationType" ADD VALUE` for `notification_run_completed`, `notification_run_failed`, `notification_run_skipped`. No backfill. Rollback: old code ignores the columns; rows of the new types must be deleted first, because the old client cannot read unknown enum values.
