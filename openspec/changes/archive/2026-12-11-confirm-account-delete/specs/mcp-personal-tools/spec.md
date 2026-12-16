## MODIFIED Requirements

### Requirement: Account and category delete via MCP
`delete_account` and `delete_category` SHALL call the same services as the web app's delete routes with the credential's user id and SHALL return `{ deleted: true, id }`. `delete_account` SHALL accept an optional `confirm` argument that only the literal `true` satisfies; its description SHALL state that confirming permanently detaches the account's transactions and deletes its holdings, and SHALL prefer `set_account_archived`. Without `confirm: true`, an account referenced by transactions or holdings SHALL NOT be deleted and the result SHALL be the same 409 message and counts as REST. Service errors SHALL surface as an MCP error result carrying the same message as the web/REST response.

#### Scenario: Delete a referenced account without confirm
- **WHEN** a write credential calls `delete_account` for an account with transactions and omits `confirm`
- **THEN** the result is an error with the confirmation-required message and nothing is deleted

#### Scenario: Delete an account
- **WHEN** a write credential calls `delete_account` with `confirm: true` for its own account
- **THEN** the account is gone and its transactions remain with a null account

#### Scenario: Delete an unreferenced account
- **WHEN** a write credential calls `delete_account` without `confirm` for an account with no references
- **THEN** the account is deleted

#### Scenario: Delete a category
- **WHEN** a write credential calls `delete_category` for its own category
- **THEN** the category is gone and its transactions remain uncategorized

#### Scenario: Read credential refused
- **WHEN** a read-only credential calls `delete_account` or `delete_category`
- **THEN** the call is refused and nothing is deleted

#### Scenario: Same error as the web path
- **WHEN** a write credential deletes another user's or an already-deleted id
- **THEN** the result is an error whose message equals the REST not-found message
