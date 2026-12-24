## Why

On phones the Notification Model ingest example is squeezed beside its Copy button and loses its line breaks, and the description is a two-row box (Odoo #135).

## What Changes

- The Form tab starts with a titled General block: Name, Active, Library status, then a full-width Description that grows with its content.
- Copy rows stack below `sm`, with the button under the value, and keep the value's line breaks.
- No new tab and no behaviour change. #221's processing-result notification settings will later go inside the General block, above Description.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `notification-models-ui`: Form tab layout.

## Impact

`apps/web/src/pages/NotificationModels/components/ModelFormTab.tsx` and `apps/web/src/components/CopyRow.tsx` (also used by Profile connect-client instructions, which get the same layout). No API change.

## Owner decision

Approved: a titled General block on the Form tab, not a separate General tab.
