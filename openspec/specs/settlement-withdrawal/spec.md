# settlement-withdrawal Specification

## Purpose
Lets the sender of a pending settlement request withdraw it without moving money.

## Requirements

### Requirement: The sender can withdraw a pending settlement request
The system SHALL let the debtor who sent a pending settlement request withdraw it, storing the status `withdrawn`. Withdrawal SHALL NOT create or change any transaction, debt or balance, and the amount SHALL be requestable again at once. It SHALL work when the request's category, group or account was deleted or archived. Read-only credentials SHALL NOT withdraw.

#### Scenario: Sender withdraws
- **WHEN** the sender withdraws their pending request
- **THEN** its status is `withdrawn`, the recipient is notified, and a new request for the same amount is accepted

#### Scenario: Someone else or a missing request
- **WHEN** the recipient, an unrelated user or an unknown id is used
- **THEN** the response is the usual not found and nothing changes

#### Scenario: Simultaneous decision
- **WHEN** a withdrawal and an approval or rejection arrive together
- **THEN** exactly one succeeds and the other answers 409

### Requirement: Notifications about a withdrawn request lead somewhere
Opening the earlier "Settlement requested" notification SHALL say the request is no longer pending and name its status.

#### Scenario: Old notification
- **WHEN** the recipient opens the notification of a withdrawn request
- **THEN** the Settlement Requests tab states the status Withdrawn
