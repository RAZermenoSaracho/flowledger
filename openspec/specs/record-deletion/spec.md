# record-deletion Specification

## Purpose
Defines how the web app confirms deleting accounts, groups and categories, and how refusals and errors are shown.

## Requirements

### Requirement: One typed-name delete dialog

Deleting an account, a group, a personal category or a group category SHALL, from a list card and from the record view alike, open the same dialog before any delete request, never a browser popup. It SHALL state that deletion is permanent and what happens to related records, require the record's exact name before Delete is enabled, and offer Delete, Archive instead and Cancel. Archive instead SHALL be absent for an archived record. Counts SHALL come from server data the user may see; while one loads or when it fails the consequence SHALL be stated without a number and deletion SHALL stay available. A pending request SHALL NOT be submitted twice, and cancelling or opening another record's dialog meanwhile SHALL NOT change that other record.

#### Scenario: Typed name
- **WHEN** the user has not typed the record's exact name
- **THEN** Delete is disabled and no delete request is sent

#### Scenario: Count unavailable
- **WHEN** the transaction count cannot be fetched
- **THEN** the dialog says the user's transactions are kept without a number

### Requirement: Refusals and errors stay visible

When the server refuses a delete because other users have records, the dialog SHALL stay open with the reason, remove Delete until it is closed, and keep Archive instead and Cancel, still naming the record; for an archived record it SHALL say the record stays archived instead of asking to archive it. When the record no longer exists the dialog SHALL offer only Cancel. A failed delete SHALL refresh the list behind the dialog. Any other delete or archive failure SHALL keep the dialog open with its message and allow another try. A refused archive or restore from a category card SHALL show the server's message on that card.

#### Scenario: Other users have records
- **WHEN** deletion is refused with the "other users have records" conflict
- **THEN** the dialog shows the reason and offers no Delete
