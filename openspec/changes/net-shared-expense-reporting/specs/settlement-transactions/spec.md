## MODIFIED Requirements

### Requirement: Approval validates both sides and explains failures
Approval SHALL validate, before committing, that the debtor's stored account and category and the creditor's chosen account and category exist, are active and belong to the respective user (or the group). A submitted expense-offset category SHALL be ignored: the accepted share already reduces the original record. Failures SHALL name the side, tell the user what to do, and contain no ids or other-party data.

#### Scenario: Debtor account archived
- **WHEN** the debtor's stored account was archived after the request
- **THEN** approval answers 400 telling the creditor the requester's account is unavailable and to reject and ask for a new request, and nothing changes

#### Scenario: Debtor category archived
- **WHEN** the debtor's stored category was archived after the request
- **THEN** approval fails the same way and creates nothing
