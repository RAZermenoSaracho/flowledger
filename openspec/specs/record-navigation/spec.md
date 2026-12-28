# record-navigation Specification

## Purpose
Previous and next navigation between the records of the list a record was opened from, without losing the list context or unsaved edits.

## Requirements

### Requirement: Previous and next follow the originating list

A record opened from a list SHALL show previous and next controls and its position and total, and SHALL move through that list's records in its displayed order with its filters, search and sorting.

#### Scenario: Filtered and sorted list

- **WHEN** the user opens the second of three filtered transactions and chooses Next
- **THEN** the third filtered transaction opens, showing "3 of 3"

#### Scenario: Page boundary

- **WHEN** the user is on the last record of a loaded page and more records match
- **THEN** Next fetches the following window with the same filters and sorting and opens its first record

#### Scenario: Record leaves the filter

- **WHEN** the user saves a change that removes the current record from the list's filter
- **THEN** previous and next still move to the neighbours it had, and no record is skipped at the next boundary

#### Scenario: Many records leave the filter between pages

- **WHEN** records left the list and no loaded record shows that the next window follows on from the last one
- **THEN** the step moves in the requested direction and says that some records may have been passed over

#### Scenario: Records added above the loaded ones

- **WHEN** records were added earlier in the list, and none were removed, while a loaded record is still within the next window
- **THEN** Next continues after the loaded records without returning to earlier ones

#### Scenario: More records added than the next window reaches

- **WHEN** so many records were added that the next window holds no loaded record
- **THEN** records already visited can be shown again, and the user is told that the list changed

#### Scenario: Previous after records were added

- **WHEN** records were added earlier in the list and Previous fetches an earlier window that cannot be shown to border the loaded records
- **THEN** records can be passed over, and the user is told

### Requirement: Previous and next wrap around the list

Previous on the first record SHALL open the last record, and Next on the last record SHALL open the first, keeping the list's context, filters, search, sorting and unsaved-change confirmation. Both SHALL be disabled only when the list holds one record, and while the record is saving or a neighbouring window is loading. For a paginated list the other end SHALL be fetched with the same query, also when the list fits in one window, read once more if the list changed size; a wrap that follows an empty neighbour fetch keeps the passed-over warning of that fetch; a failed or empty fetch SHALL leave the user and any draft in place and show the load error. An unpaginated list of more than 1,000 records is not held whole in history, so its controls move within, and do not wrap past, the 1,000 records around the opened one.

#### Scenario: Wrap across pages

- **WHEN** the user is on record 1 of N of a paginated list and chooses Previous
- **THEN** the last record of the real last page opens, showing "N of N", and Next returns to record 1

#### Scenario: List changed size

- **WHEN** records were added or removed since the list was opened and the user steps past an end
- **THEN** the current first or last record opens with the current total

#### Scenario: Only one record left

- **WHEN** a step finds that the open record is the only one left
- **THEN** it stays open, shows "1 of 1" with both controls disabled, announces politely that it is the only record, and keeps any draft

### Requirement: Previous and next match the options menu

The previous and next buttons SHALL have the same size, alignment, border, radius, colours, hover, focus and disabled styles and icon size as the record header's options menu button, in both themes and at every width.

#### Scenario: Header

- **WHEN** a record with the controls is viewed on a phone or desktop
- **THEN** Previous, Next and the options button have equal width and height and share a top edge, with or without unsaved edits

### Requirement: No navigation without an originating list

A record opened by address or from somewhere other than a list SHALL NOT show the controls.

#### Scenario: Deep link

- **WHEN** the user loads a record address directly
- **THEN** no previous or next control is shown

### Requirement: Edits never cross records

Choosing previous or next with unsaved edits SHALL ask to keep editing or discard. No unsaved value SHALL appear on or be saved to another record.

#### Scenario: Dirty draft

- **WHEN** the user edits a field and chooses Next
- **THEN** a confirmation appears, and Keep editing leaves the record and its edit in place

### Requirement: The list is restored on return

Returning from a record to its list SHALL restore the search, filters, sorting, grouping and page window.

#### Scenario: Back arrow after paging

- **WHEN** the user moves to a record on the next page and uses the back arrow
- **THEN** the list shows that page with the same filters and sorting

#### Scenario: Another user in the same tab

- **WHEN** a user goes back to a history entry that another user created
- **THEN** that user's search, page and record controls are not restored

### Requirement: Late results never move the user

An archive, delete or leave that succeeds after the user left the record (previous or next, browser Back, a menu link) SHALL refresh the data and SHALL NOT navigate. Leaving the list after a delete or a leave SHALL replace the removed record's history entry.

#### Scenario: Delete finishes after Next

- **WHEN** a delete is still pending, the user chooses Next, edits the next record and the delete succeeds
- **THEN** the next record, its unsaved edit and its position stay

#### Scenario: Back after delete

- **WHEN** the user deletes a record, lands on its list and uses browser Back
- **THEN** the deleted record is not reopened

### Requirement: Navigation respects permissions

Neighbouring records SHALL be read only through the existing user-scoped endpoints. A record that is no longer accessible SHALL show the standard not-found state.

#### Scenario: Access revoked

- **WHEN** the next record was deleted or is no longer shared with the user
- **THEN** the not-found state is shown with the controls, and no record data

### Requirement: Controls fit narrow screens

The record header SHALL show the controls without horizontal overflow at 320 px and SHALL label them for assistive technology. The buttons SHALL be described by the record's name and position, so a step announces where it landed.

#### Scenario: Phone

- **WHEN** a dirty record with the controls is viewed at 320 px
- **THEN** Previous, Next, Save, Cancel and the actions menu share one row without horizontal scrolling, and the position is hidden from sight but still read by assistive technology
