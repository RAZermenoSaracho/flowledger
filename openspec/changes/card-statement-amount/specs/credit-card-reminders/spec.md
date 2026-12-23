## ADDED Requirements

### Requirement: Reminders follow the confirmed amount

Card reminders SHALL use the period's required amount (the confirmed statement amount, else the closing debt) for whether a notice applies, its amount text and its status, and SHALL say when the amount was confirmed by the user. Dedupe keys SHALL NOT change, so entering or changing an amount never resends an event already sent.

#### Scenario: Confirmed amount fully paid
- **WHEN** the user has paid the confirmed amount but less than the calculated debt, after the due date
- **THEN** no overdue reminder is created for that period

#### Scenario: Confirmed amount above a zero calculation
- **WHEN** calculated debt is 0, 500 is confirmed and the due date is 2 days away
- **THEN** a due-soon reminder for 500 is created
