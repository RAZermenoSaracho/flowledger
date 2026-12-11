## MODIFIED Requirements

### Requirement: Account and category deletion
`DELETE /v1/accounts/:id` and `DELETE /v1/categories/:id` SHALL invoke the same controller and service as the web app's `DELETE /accounts/:id` and `DELETE /categories/:id`, with identical authorization, business rules, status (204) and error responses. An account that is referenced by transactions (as `accountId` or `transferToAccountId`) or holdings SHALL be deleted only when the request carries `?confirm=true`; otherwise the response SHALL be 409 with `details { transactionCount, holdingCount }` and nothing SHALL change. An account with no references SHALL delete without confirmation. No other guard SHALL be added beyond the web app's.

#### Scenario: Delete an unreferenced account
- **WHEN** a write key deletes its own account that has no transactions or holdings
- **THEN** the response is 204 and the account is gone

#### Scenario: Delete a referenced account without confirmation
- **WHEN** a write key deletes its own account that has transactions or holdings and omits `confirm`
- **THEN** the response is 409 with the counts in `details` and the account, transactions and holdings are unchanged

#### Scenario: Delete an account
- **WHEN** a write key deletes it with `?confirm=true`
- **THEN** the response is 204, the account and its holdings are gone, its transactions remain with a null account, and a transfer touching it keeps its other leg's account

#### Scenario: Delete a category
- **WHEN** a write key deletes its own category
- **THEN** the response is 204, the category is gone and its transactions remain uncategorized

#### Scenario: Read key refused
- **WHEN** a read-only key calls either DELETE route, with or without `confirm`
- **THEN** the response is 403 and nothing is deleted

#### Scenario: Cross-user and repeat delete
- **WHEN** a write key deletes another user's id, or the same id twice
- **THEN** the response is 404 (the web app's not-found message) and the other user's record is unchanged

#### Scenario: Guarded case matches the web app
- **WHEN** a write key deletes a group category without being group admin
- **THEN** the response is the same error the web app returns
