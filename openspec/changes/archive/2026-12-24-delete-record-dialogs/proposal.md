## Why
Deleting a group or a category asked through a browser popup, and the server's refusal ("other users have records") arrived as a second popup that is easy to miss (Odoo #286). A refused archive or restore of a category showed nothing (Odoo #283).

## What Changes
- Accounts, groups, personal categories and group categories share the account's typed-name delete dialog.
- A refusal stays in the dialog, which then offers only Archive instead and Cancel.
- Category cards show a refused archive or restore.
- No API, schema or permission change.

## Capabilities
### New Capabilities
- `record-deletion`: how the web app confirms and reports the deletion of accounts, groups and categories.

## Impact
`apps/web` only, plus API integration tests of the existing delete guards.
