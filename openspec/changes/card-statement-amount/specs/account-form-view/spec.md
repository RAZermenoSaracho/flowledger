## ADDED Requirements

### Requirement: Confirming a statement amount

On the Credit card tab, each closed period SHALL let the owner enter the bank's payment required to avoid interest, stating that it is the statement figure and not the minimum payment. A confirmed period SHALL show the confirmed amount marked as entered by the user, the calculated debt, the difference (worded plainly when the bank asks for more) and a reset. The tab summary SHALL mark a confirmed amount to avoid interest and show the current-period amount, explaining a negative one as a credit balance when there is one, as more billed than recorded when the confirmed amount exceeds the calculated debt, and otherwise as including payments dated after the statement. An amount stored on an open period SHALL be shown as not applied, with a reset. The entry SHALL say to enter the amount printed on the statement and that payments dated after closing are subtracted automatically. Controls SHALL be keyboard operable and labelled, show save errors, and not overflow at 320 px.

#### Scenario: Enter and reset
- **WHEN** the owner enters an amount for a closed period and later resets it
- **THEN** the figures update without a reload and return to the calculated values

#### Scenario: Open period
- **WHEN** the open period is shown
- **THEN** it offers no amount entry
