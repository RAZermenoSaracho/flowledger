## MODIFIED Requirements

### Requirement: Billing notifications

For each active, configured card, the system SHALL evaluate two periods: the latest closed period, and the most recent period whose due boundary has passed. A period's **required amount** is its confirmed statement amount when one is stored, else its closing debt. It SHALL create in-app notifications of these types, each when its condition holds:

| Type | Condition |
|---|---|
| `credit_card_period_closed` | the latest closed period has a required amount greater than 0 |
| `credit_card_payment_due_soon` | the latest closed period's due date is 3 days away or less, its due boundary has not passed, and remaining is greater than 0 |
| `credit_card_period_partially_paid` | in the latest closed period, payments plus credits are greater than 0 and remaining is greater than 0 |
| `credit_card_period_paid` | the latest closed period has a required amount greater than 0 and remaining 0 |
| `credit_card_payment_overdue` | the most recent period whose due boundary has passed has remaining greater than 0 and, when it has no confirmed amount, current card debt greater than 0 |

Each notification SHALL state:
- the card name;
- the closing debt, and when the amount was confirmed, the confirmed amount marked as confirmed by the user;
- the remaining amount;
- the due date;
- the days remaining or overdue;
- the status.

Its metadata SHALL carry the account id and the period's closing date. Selecting it SHALL open that account's Credit card tab.

Other periods and archived accounts SHALL NOT generate notifications. Delivery is in-app only. Dedupe keys SHALL NOT depend on any amount, so entering or changing a confirmed amount never resends an event already sent.

#### Scenario: Closing and due soon
- **WHEN** a period closes 2027-01-20 with debt 10000, due 2027-02-20, and stays unpaid
- **THEN** one "period closed" notification appears after closing, and one "due soon" notification appears on or after 2027-02-17, stating 10000 remaining and the days left

#### Scenario: Partial then paid
- **WHEN** 6000 and later 4000 are paid before the due date
- **THEN** one "partially paid" notification with 4000 remaining appears, then one "paid" notification, and no due-soon or overdue reminder follows the payment in full

#### Scenario: Overdue
- **WHEN** 4000 is still remaining after 2027-02-20 ends in the billing time zone, even though the next period closed at the same boundary
- **THEN** one "overdue" notification for the period closing 2027-01-20 appears

#### Scenario: Confirmed amount fully paid
- **WHEN** the user has paid the confirmed amount but less than the calculated debt, after the due date
- **THEN** no overdue reminder is created for that period

#### Scenario: Confirmed amount above the recorded debt
- **WHEN** calculated debt is 15000, 17000 is confirmed, 15000 is paid and the due date has passed
- **THEN** an overdue reminder states 2000 remaining, although the card's debt is 0

#### Scenario: Confirmed amount above a zero calculation
- **WHEN** calculated debt is 0 and 500 is confirmed
- **THEN** a due-soon reminder for 500 is created 2 days before the due date, and an overdue one after it
