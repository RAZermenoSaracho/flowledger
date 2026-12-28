## Why

Accounts and Groups could only be acted on after opening the record. The owner asked for the same actions on each list card (#220).

## What Changes

- Every Account and Group card in the list gets a three-dot menu with the actions of its record view: Archive or Restore and Delete for accounts; Archive or Restore and Delete for group admins, and Leave group for every member.
- The list and the record view share one definition of each record's actions, confirmations and errors. A refused action is now shown in both places.
- The shared actions menu opens upwards when there is no room below it.

Every action of both record views applies from the list. Resync and Reconnect on a synced account belong to the sync panel, not the actions menu, and stay in the record view.

## Capabilities

### Modified Capabilities

- `account-form-view`: account actions are also offered on the list cards.
- `group-overview`: group actions are also offered on the list cards.

## Impact

`apps/web` only. No API, schema or shared-package change.
