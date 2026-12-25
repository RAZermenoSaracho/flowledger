## Why

Record detail pages keep the same component instance when only the record id changes. An unsaved edit, open dialog or error on one record carries over to the next, and Save writes the edit to the wrong record (for example after browser Back).

## What Changes

- The authenticated layout remounts the routed page whenever the pathname changes, so no page state crosses records. Query-string changes (tabs, highlights) keep the page mounted.

## Capabilities

### Modified Capabilities

- `editable-form-view`: a record view never shows or saves another record's draft.

## Impact

`apps/web` only (`AppLayout` and a regression test). No API, data or dependency change.
