## MODIFIED Requirements

### Requirement: Slots and bindings

A model SHALL declare slots, each with a key, a kind (`account`, `category` or `group`), a label and a required flag. The model SHALL bind slots to records. A binding SHALL reference a non-archived record of the slot's kind that belongs to the model owner, except that a binding equal to the one already stored for the same slot key and kind MAY reference a record archived since it was bound. The model editor SHALL keep such a binding selected and labelled "(archived)" and SHALL not offer other archived records.

#### Scenario: Bind own record
- **WHEN** the owner binds an `account` slot to one of their active accounts
- **THEN** the binding is saved

#### Scenario: Bind a foreign or archived record
- **WHEN** the owner binds a slot to another user's record, to an archived record, or to a record of the wrong kind
- **THEN** the request is rejected and the binding is not saved

#### Scenario: Unchanged binding to a since-archived record
- **WHEN** a bound record is archived and the owner then edits the model without changing that binding
- **THEN** the update succeeds and the binding is kept
