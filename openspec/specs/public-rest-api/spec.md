# public-rest-api Specification

## Purpose
Defines the key-authenticated `/v1` REST surface: an explicit allowlist of read and write operations on the owner's accounts, categories and transactions, with scope enforcement, bounded pagination and auditing of writes.

## Requirements

### Requirement: Explicit route allowlist
The system SHALL expose exactly these routes under `/v1`:
- Existing: GET `/v1/accounts`, GET `/v1/categories`, GET `/v1/transactions`, GET `/v1/transactions/summary`, GET `/v1/transactions/:id`, POST `/v1/transactions`, PUT `/v1/transactions/:id`.
- Reads: GET `/v1/debts`, GET `/v1/reports/summary`, GET `/v1/reports/by-category`, GET `/v1/reports/monthly-cashflow`, GET `/v1/currencies`, GET `/v1/currencies/rate`, GET `/v1/currencies/securities`, GET `/v1/notifications`, GET `/v1/imported-transactions`, GET `/v1/notifications/unread-count`, GET `/v1/me`, GET `/v1/accounts/:id/credit-card`, GET `/v1/accounts/:id/holdings`.
- Writes: POST `/v1/accounts`, PUT `/v1/accounts/:id`, PATCH `/v1/accounts/:id/holdings`, POST `/v1/accounts/:id/archive`, POST `/v1/accounts/:id/restore`, POST `/v1/categories`, PUT `/v1/categories/:id`, POST `/v1/categories/:id/archive`, POST `/v1/categories/:id/restore`, DELETE `/v1/transactions/:id`, DELETE `/v1/accounts/:id`, DELETE `/v1/categories/:id`, PATCH `/v1/notifications/:id/read`, PATCH `/v1/notifications/read-all`, PATCH `/v1/me`, PATCH `/v1/imported-transactions/:id`, POST `/v1/imported-transactions/:id/{ignore,unignore,import}`, POST `/v1/imported-transactions/batch-{ignore,unignore,import}`.

- Consent, blocking and discovery: POST `/v1/shared-expenses/:id/accept`, POST `/v1/shared-expenses/:id/reject`, POST `/v1/users/blocks`, DELETE `/v1/users/blocks/:userId` (`write`); GET `/v1/users/blocks`, GET `/v1/users/search` (`read`). `GET /v1/users/username-availability` is web-only and stays unrouted.

Every other method/path under `/v1` SHALL return 404 with a JSON body `{ "message": ... }`.

#### Scenario: Listed route works
- **WHEN** a valid key with sufficient scope calls a listed route with valid input
- **THEN** the response has the same status and body shape as the equivalent internal route (200, 201 for creates, 204 for DELETE), except for the caps in "Bounded list responses"

#### Scenario: Unlisted route
- **WHEN** an authenticated client calls `GET /v1/nothing` or `DELETE /v1/imported-transactions/:id`
- **THEN** the response is 404 with a JSON message

#### Scenario: DELETE is not exposed
- **WHEN** an authenticated client calls `DELETE /v1/groups/:id` or `DELETE /v1/shared-expenses/:id`
- **THEN** the response is 404 and the record is unchanged

#### Scenario: Transaction delete is routable
- **WHEN** a write key calls `DELETE /v1/transactions/:id` for its own transaction
- **THEN** the response is 204 and the transaction no longer exists

#### Scenario: Holdings routes
- **WHEN** a read key calls `GET /v1/accounts/:id/holdings` for its own account, and a write key calls `PATCH /v1/accounts/:id/holdings`
- **THEN** both return the same body as the internal routes, a read key's PATCH is rejected by scope enforcement, and the per-account-type kind rules apply exactly as on the internal routes

#### Scenario: Security search route
- **WHEN** a read key calls `GET /v1/currencies/securities?q=AAPL`
- **THEN** it returns the same `{ available, results }` body as the internal route, and the provider API key never appears in the response

### Requirement: Credential authentication
Every `/v1` request SHALL carry `Authorization: Bearer <api key>` for an active, unexpired API key whose user exists. Missing, malformed, revoked, expired or unknown credentials, and web-session JWTs, SHALL return 401. The user identity SHALL come only from the verified credential.

#### Scenario: Web JWT rejected
- **WHEN** a request to any `/v1` route carries a valid web-session JWT
- **THEN** the response is 401

#### Scenario: No credential
- **WHEN** a request to a listed or unlisted `/v1` path has no Authorization header
- **THEN** the response is 401

#### Scenario: Revoked or expired key
- **WHEN** a revoked or expired key is used
- **THEN** the response is 401

### Requirement: Scope enforcement
GET routes SHALL require the `read` scope; POST, PUT, PATCH and DELETE routes SHALL require `write`. A key with `write` SHALL also satisfy `read`. A missing scope SHALL return 403.

#### Scenario: Read key writes
- **WHEN** a read-only key calls any POST, PUT or DELETE route under `/v1`
- **THEN** the response is 403 and nothing is created, changed or deleted

#### Scenario: Write key reads
- **WHEN** a read+write key calls a GET route
- **THEN** the response is 200

#### Scenario: Scope checked before validation
- **WHEN** a read-only key sends an invalid body to POST
- **THEN** the response is 403, not 400

### Requirement: Ownership isolation
Every route SHALL act only on the credential owner's data using the same ownership rules as the internal API. A resource id belonging to another user SHALL be indistinguishable from a missing one.

#### Scenario: Cross-user read
- **WHEN** user A's key requests `GET /v1/transactions/:id` for user B's transaction
- **THEN** the response is 404

#### Scenario: Cross-user write
- **WHEN** user A's write key calls `PUT /v1/transactions/:id` for user B's transaction
- **THEN** the response is 404 and B's transaction is unchanged

#### Scenario: Lists are scoped
- **WHEN** user A lists transactions, accounts or categories
- **THEN** no record of user B appears

#### Scenario: Cross-user reference in a body
- **WHEN** user A creates a transaction referencing user B's `accountId`
- **THEN** the request is rejected exactly as the internal API rejects it and no transaction is created

### Requirement: Input validation and query format
Request bodies and query parameters SHALL be validated with the shared schemas used by the internal API. List and summary routes SHALL accept the same `query` parameter (a JSON-encoded datasieve expression) as the internal routes. Validation failures SHALL return 400 with the existing error shape.

#### Scenario: Invalid body
- **WHEN** a write key posts a transaction missing required fields
- **THEN** the response is 400 with `message: "Validation failed"` and `issues`

#### Scenario: Malformed query
- **WHEN** `query` is not valid JSON
- **THEN** the response is 400

### Requirement: Bounded transaction pagination
`GET /v1/transactions` SHALL return at most 100 rows per request. When the `query` omits pagination the system SHALL apply page 1 with page size 50. A requested page size above 100 SHALL be reduced to 100. A page size below 1 or non-offset pagination SHALL return 400. This policy SHALL NOT affect the internal `/transactions` routes.

#### Scenario: Default page size
- **WHEN** a client lists transactions without pagination and the user has more than 50
- **THEN** 50 rows are returned and `meta` reports total and page count

#### Scenario: Oversized page clamped
- **WHEN** the query asks for `pageSize` 500
- **THEN** at most 100 rows are returned and `meta.pageSize` is 100

#### Scenario: Internal route unchanged
- **WHEN** the web app lists transactions through `/transactions` with its own pagination or none
- **THEN** behaviour is identical to before this change

### Requirement: Error shape
Errors SHALL use the existing JSON shape `{ "message": string, ...details }` with status 400, 401, 403, 404, 413, 415, 429 or 500. A malformed JSON body SHALL return 400, a body over the size limit 413, and an unsupported content encoding or charset 415, none of them logged as unhandled errors. Error bodies SHALL NOT contain credential material.

#### Scenario: Unauthorized body
- **WHEN** authentication fails
- **THEN** the body is JSON with a `message` and never echoes the presented token

#### Scenario: Malformed JSON
- **WHEN** a request sends `{bad` with `Content-Type: application/json`
- **THEN** the response is 400 with `message` `Invalid request body`

#### Scenario: Oversized body
- **WHEN** a request body exceeds the parser limit
- **THEN** the response is 413

### Requirement: Rate limiting
All `/v1` requests, including unauthenticated and unlisted-path requests, SHALL pass through the shared rate limiter and return 429 when exceeded.

#### Scenario: Limit exceeded
- **WHEN** a client exceeds the configured request budget
- **THEN** the response is 429

### Requirement: Write auditing
Each POST, PUT, PATCH and DELETE under `/v1`, whether it succeeds or fails after authentication and scope checks, SHALL emit exactly one audit log line with user id, credential kind and id, operation, resource id when known, and HTTP status. For creates the resource id SHALL be the id of the created transaction, account or category. The line SHALL NOT contain secrets or request bodies. A request rejected for missing scope SHALL also be audited with status 403.

#### Scenario: Successful create
- **WHEN** a write key creates a transaction, account or category
- **THEN** one audit line has `op` for create, the new resource id and status 201

#### Scenario: Failed update
- **WHEN** a write key updates another user's transaction
- **THEN** one audit line records status 404 and the requested id

#### Scenario: Delete audited
- **WHEN** a write key deletes a transaction, or a read key attempts it
- **THEN** one audit line records status 204, or 403 respectively, with the requested id

#### Scenario: Reads not audited
- **WHEN** a GET succeeds
- **THEN** no audit line is emitted

### Requirement: Account and category writes
`POST /v1/accounts` and `POST /v1/categories` SHALL validate the body with the shared account and category schemas and create the record for the credential's user. `PUT` SHALL accept a partial body validated by the shared update schemas. Keys outside the schema SHALL NOT reach persistence. `POST .../archive` SHALL soft-archive and `POST .../restore` SHALL reactivate; repeating either SHALL succeed with the same final state. Ownership and group-category admin rules SHALL be those of the existing services.

#### Scenario: Create account
- **WHEN** a write key posts a valid account
- **THEN** the response is 201 and the account belongs to the key's user

#### Scenario: Mass-assignment attempt
- **WHEN** a write key sends `PUT /v1/accounts/:id` with extra keys `userId` and `isArchived`
- **THEN** those keys are ignored (or rejected as 400) and the owner and archive state are unchanged

#### Scenario: Archive and restore
- **WHEN** a write key archives an account and then restores it
- **THEN** each returns 200, the transactions of the account are unchanged, and a second archive leaves it archived

#### Scenario: Cross-user account or category
- **WHEN** user A's write key calls PUT, archive or restore on user B's account or category
- **THEN** the response is 404 and B's record is unchanged

#### Scenario: Archived category on new transaction
- **WHEN** a transaction is created with an archived category
- **THEN** the request is rejected exactly as the internal API rejects it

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

### Requirement: Transaction deletion
`DELETE /v1/transactions/:id` SHALL call the existing `deleteTransaction` service. It SHALL return 404 for another user's or missing id. It SHALL remove the caller's related notifications and the caller's transaction only; a linked shared expense in which another user has a financial stake SHALL be kept, detached, with its participants and settlement requests unchanged. Deleting a transfer SHALL remove the single transfer row. Deleting a transaction created by an approved settlement SHALL leave the settlement request and the other user's records in place with only the caller's transaction link cleared. A repeated delete SHALL return 404.

#### Scenario: Cross-user delete
- **WHEN** user A's write key deletes user B's transaction
- **THEN** the response is 404 and B's transaction exists

#### Scenario: Delete transfer
- **WHEN** a write key deletes a transfer
- **THEN** the response is 204 and the transfer no longer affects either account's balance

#### Scenario: Delete with shared expense
- **WHEN** a write key deletes a transaction that has a shared expense with an accepted participant and a settlement request
- **THEN** the response is 204, the transaction is gone, and the shared expense, participant and settlement request remain unchanged for the participant

#### Scenario: Delete settlement payment
- **WHEN** a write key deletes a transaction generated by an approved settlement
- **THEN** the response is 204, the settlement request still exists with status approved and the other user's link and transaction intact

#### Scenario: Repeat delete
- **WHEN** the same delete is sent twice
- **THEN** the second response is 404

### Requirement: Read endpoints
`GET /v1/debts`, `/v1/reports/*`, `/v1/currencies`, `/v1/currencies/rate`, `/v1/notifications` and `/v1/imported-transactions` SHALL require `read`, reuse the internal validators and services, return only the credential owner's data, and never mutate. Imported transactions are listed here; their review actions are specified in "Imported-transaction review".

#### Scenario: Reports validated
- **WHEN** a client calls `GET /v1/reports/summary` with an invalid filter
- **THEN** the response is 400 with the existing validation error shape

#### Scenario: Reads scoped to owner
- **WHEN** user A calls the debts, notifications or imported-transactions list
- **THEN** no row belonging only to user B appears

### Requirement: Bounded list responses
`GET /v1/debts` and `GET /v1/imported-transactions` SHALL return at most 100 rows per list and include the total. `GET /v1/notifications` SHALL return at most 50. The caps SHALL NOT affect the internal routes.

#### Scenario: Oversized import queue
- **WHEN** the user has 250 imported transactions
- **THEN** 100 are returned with `total` 250

#### Scenario: Internal route unchanged
- **WHEN** the web app lists imported transactions through `/transactions/imported`
- **THEN** behaviour is identical to before this change

### Requirement: Imported-transaction review
`PATCH /v1/imported-transactions/:id`, `POST /v1/imported-transactions/:id/ignore`, `/unignore` and `/import` SHALL call the same controllers and services as the web app's `/transactions/imported/:id` routes with identical authorization, validation and errors; an id of another user or a missing id SHALL return 404 and a row in the wrong status SHALL return 400. The batch routes `POST /v1/imported-transactions/batch-ignore`, `/batch-unignore` and `/batch-import` SHALL accept only `{ selection: { mode: "ids", ids: [1 to 50 ids] } }` (plus an optional `categoryId` for import) and SHALL reject the `filtered` mode, an empty list and more than 50 ids with 400. A batch SHALL validate every row before changing any and SHALL be atomic: one row in the wrong status or without a valid category returns 400 with a per-row `errors` list and changes nothing, and a failure while writing any row SHALL roll back every row of the batch. Every requested id that is missing or not the caller's SHALL fail the batch with 400 and an `errors` entry for that id; the message SHALL be identical for a missing id and another user's id, and nothing SHALL change. A batch import that resolves to more than 500 rows (web `filtered` mode or a long web `ids` list) SHALL fail with 400 and change nothing. Each route SHALL require `write` and be audited.

#### Scenario: Batch is all-or-nothing
- **WHEN** a batch includes one row that is not pending
- **THEN** the response is 400 listing that row and every other row is unchanged

#### Scenario: Failure mid-write rolls back
- **WHEN** creating one row of a batch import fails after other rows were created in the same request
- **THEN** no `Transaction` from the batch exists and every row is still pending

#### Scenario: Unknown or foreign id fails the batch
- **WHEN** a batch names one id that does not exist and one that belongs to another user, plus valid pending ids
- **THEN** the response is 400 with the same `errors` message for both ids, no row is imported and B's row is unchanged

#### Scenario: Batch limits
- **WHEN** a batch uses `mode: "filtered"`, an empty `ids`, or 51 ids
- **THEN** the response is 400 and nothing changes

#### Scenario: Set category
- **WHEN** a write key patches a pending imported row with a category of the matching type
- **THEN** the response is 200 and the row has that category; a category of the wrong type returns 400

#### Scenario: Ignore and unignore
- **WHEN** a write key ignores a pending row and then unignores it
- **THEN** the status goes pending, ignored, pending; ignoring a non-pending row returns 400

#### Scenario: Import
- **WHEN** a write key imports a pending row that has a category
- **THEN** the response is 201, a transaction exists for the user, the row is processed, and importing it again returns 400

#### Scenario: Cross-user
- **WHEN** user A's write key acts on user B's imported row
- **THEN** single routes return 404 and batch routes act on nothing; B's row is unchanged

#### Scenario: Read key
- **WHEN** a read-only key calls any review route
- **THEN** the response is 403 and nothing changes

### Requirement: Notification state
`GET /v1/notifications/unread-count` (read) SHALL return `{ count }` of the caller's unread notifications. `PATCH /v1/notifications/:id/read` and `PATCH /v1/notifications/read-all` (write) SHALL reuse the web controllers; the first returns 404 for another user's id and the second only affects the caller's notifications.

#### Scenario: Mark one read
- **WHEN** a write key marks its own notification read
- **THEN** the response is 200, the count drops by one, and another user's notification is untouched

#### Scenario: Cross-user notification
- **WHEN** a write key marks another user's notification read
- **THEN** the response is 404 and that notification stays unread

### Requirement: Own profile
`GET /v1/me` (read) SHALL return the caller's profile without the password hash. `PATCH /v1/me` (write) SHALL accept only `name` and `preferredCurrency` (null clears it, at least one required), SHALL call the existing profile update with the unchanged email, and SHALL NOT allow changing email, password or plan.

#### Scenario: Update preferences
- **WHEN** a write key sends `{ name, preferredCurrency }` plus `email`, `planType` and `password`
- **THEN** name and currency change and email, plan and password are unchanged

#### Scenario: Empty update
- **WHEN** a write key sends `{}`
- **THEN** the response is 400

### Requirement: Group, shared-expense and settlement routes
In addition to the routes already allowlisted, `/v1` SHALL expose: GET `/v1/groups`, GET `/v1/groups/:id`, GET `/v1/shared-expenses`, GET `/v1/shared-expenses/:id`, GET `/v1/users/search` (`read`); POST `/v1/groups`, PUT `/v1/groups/:id`, POST `/v1/groups/:id/archive`, POST `/v1/groups/:id/restore`, POST `/v1/groups/:id/members`, POST `/v1/groups/:id/categories`, DELETE `/v1/groups/:id/members/:userId`, POST `/v1/shared-expenses`, DELETE `/v1/shared-expenses/:id`, POST `/v1/debts/:id/settlement-request`, POST `/v1/settlements/:id/approve`, POST `/v1/settlements/:id/reject`, DELETE `/v1/settlements/:id` (`write`). Each SHALL reuse the internal controller, validator and service. `DELETE /v1/shared-expenses/:id` SHALL be audited as `sharedExpense.delete` and `DELETE /v1/settlements/:id` as `settlement.delete`. The following SHALL remain unrouted (404): DELETE `/v1/groups/:id`, PUT `/v1/shared-expenses/:id`, POST `/v1/debts/:id/settle`, and the batch settlement and batch approval routes.

#### Scenario: Excluded operations
- **WHEN** a write key calls `DELETE /v1/groups/:id`, `PUT /v1/shared-expenses/:id`, or `POST /v1/debts/:id/settle`
- **THEN** the response is 404 and nothing changes

#### Scenario: Read key refused
- **WHEN** a read-only key calls any of the thirteen write routes
- **THEN** the response is 403, nothing changes, and the call is audited

#### Scenario: Deletes are audited and scoped
- **WHEN** a write key deletes a shared expense it owns or a settlement it is creditor of
- **THEN** one audit line records `sharedExpense.delete` or `settlement.delete` with the id and status 2xx, and for any other user the status is 404

### Requirement: Group authorization
Group reads SHALL require membership and group updates, archive and restore SHALL require group admin, as enforced by the existing services. Other users SHALL receive 404.

#### Scenario: Non-member
- **WHEN** a user who is not a member requests `GET /v1/groups/:id`
- **THEN** the response is 404

#### Scenario: Non-admin
- **WHEN** a member who is not an admin calls PUT, archive or restore
- **THEN** the response is 404 and the group is unchanged

#### Scenario: Archive and restore
- **WHEN** an admin archives then restores a group
- **THEN** each returns 200 and a repeat call leaves the same final state

### Requirement: Member removal
`DELETE /v1/groups/:id/members/:userId` SHALL allow a member to remove themself and a group admin to remove any member, returning 204; any other caller SHALL receive 404. It SHALL revoke the removed user's group-category access.

#### Scenario: Self-leave
- **WHEN** a member deletes their own membership
- **THEN** the response is 204 and they no longer see the group

#### Scenario: Admin removes member
- **WHEN** an admin removes another member
- **THEN** the response is 204

#### Scenario: Non-admin removes another
- **WHEN** a non-admin member removes another member
- **THEN** the response is 404 and the membership remains

### Requirement: Shared expense creation
`POST /v1/shared-expenses` SHALL validate the body with `sharedExpenseSchema`, SHALL require the referenced transaction to be owned by the caller (404 for a foreign or missing transaction), and SHALL apply the same participant rules as the web: any existing app user who is not blocked, plus manual participants, on group and non-group transactions, owner excluded, shares not exceeding the amount. App-user participants SHALL be created `proposed`.

#### Scenario: Non-group transaction
- **WHEN** the transaction has no group and the participants are valid
- **THEN** the response is 201 and the participants are notified

#### Scenario: Non-member participant
- **WHEN** a participant is not a member of the transaction's group
- **THEN** the response is 201 and the participant sees only the shared expense summary

#### Scenario: Blocked participant
- **WHEN** a participant has blocked the caller
- **THEN** the response is 400 "This user can't be invited." and nothing is created

#### Scenario: Foreign transaction
- **WHEN** the transaction belongs to another user
- **THEN** the response is 404

#### Scenario: Valid
- **WHEN** an owner posts a valid shared expense
- **THEN** the response is 201, shares are `proposed` and participants are notified

### Requirement: Settlement requests and decisions
`POST /v1/debts/:id/settlement-request` SHALL succeed only for the debtor, for an outstanding amount, with no existing pending request. `POST /v1/settlements/:id/approve` and `/reject` SHALL succeed only for the creditor while the request is pending; approve SHALL create the debtor expense and creditor income transactions and update participant paid state in one database transaction; reject SHALL only change the status. A non-party or already-decided request SHALL return 404.

#### Scenario: Debtor requests
- **WHEN** the debtor posts a valid request
- **THEN** the response is 201 and the creditor is notified

#### Scenario: Wrong party requests
- **WHEN** the creditor or an unrelated user posts the request
- **THEN** the response is 404 and no request exists

#### Scenario: Creditor approves
- **WHEN** the creditor approves a pending request with their account and category
- **THEN** two transactions (debtor expense, creditor income) exist, the participant paid amount is updated and the request is approved

#### Scenario: Debtor approves
- **WHEN** the debtor calls approve on their own request
- **THEN** the response is 404 and the request is still pending

#### Scenario: Reject
- **WHEN** the creditor rejects a pending request
- **THEN** the request is rejected and no transactions are created

#### Scenario: Already decided
- **WHEN** approve or reject is called on a non-pending request
- **THEN** the response is 404

### Requirement: Bounded shared-expense list
`GET /v1/shared-expenses` SHALL return at most 100 rows with `total`, and only shared expenses where the caller is owner or participant.

#### Scenario: Oversized list
- **WHEN** the caller is involved in 250 shared expenses
- **THEN** 100 are returned with `total` 250

#### Scenario: Unrelated expense
- **WHEN** a shared expense involves only other users
- **THEN** it does not appear and `GET /v1/shared-expenses/:id` returns 404

### Requirement: User search
`GET /v1/users/search` (`read`) SHALL match username only (exact first, then prefix), return other users as `{ id, username, displayName }` only, exclude the caller and users blocked in either direction, require a query of at least 3 characters and return at most 10 results, with the same per-user limiter as the web. A shorter query or a limit above 10 SHALL be rejected with 400.

#### Scenario: Short query
- **WHEN** `q` has fewer than 3 characters
- **THEN** the response is 400

#### Scenario: Result cap
- **WHEN** more than 10 users match
- **THEN** at most 10 are returned and the caller is never among them

#### Scenario: No email or name matching
- **WHEN** `q` equals a user's email
- **THEN** that user is not returned and no result contains an email

### Requirement: Group member add
`POST /v1/groups/:id/members` SHALL add the user named by `userId` as a `member`, only for a group admin and an active group; the target is notified and gains access to the group's categories. The response SHALL contain the added user's public identity only. A non-admin member or non-member SHALL receive 404, a read key 403, an existing member 409, an unknown user or self or archived group 400.

#### Scenario: Admin adds
- **WHEN** an admin posts a valid `userId`
- **THEN** the response is 201, the user is a member, a notification exists and no email is returned

#### Scenario: Non-admin
- **WHEN** a non-admin member or a stranger posts
- **THEN** the response is 404 and nothing changes

#### Scenario: Read key
- **WHEN** a read-only key posts
- **THEN** the response is 403 and nothing changes

### Requirement: Group category create
`POST /v1/groups/:id/categories` SHALL create a category for the group, only for a group admin and an active group, granting every current member access. A non-admin or non-member SHALL receive 404 and a read key 403.

#### Scenario: Admin creates
- **WHEN** an admin posts a valid category
- **THEN** the response is 201 and each member has access to it

#### Scenario: Non-admin or read key
- **WHEN** a non-admin, a stranger or a read-only key posts
- **THEN** the response is 404 (or 403 for the key) and no category is created

### Requirement: Consent and blocking routes

`/v1` SHALL additionally expose `POST /v1/shared-expenses/:id/accept` and `/reject` (`write`), `GET /v1/users/blocks` (`read`), and `POST /v1/users/blocks` and `DELETE /v1/users/blocks/:userId` (`write`), each reusing the web controller, validator and service. `PUT` and `DELETE /v1/shared-expenses/:id` SHALL remain unrouted. Responses SHALL use public identities.

#### Scenario: Accept via v1
- **WHEN** a participant's write key accepts a proposed share
- **THEN** the share becomes `accepted` exactly as on the web

#### Scenario: Not the participant
- **WHEN** another user's key calls accept
- **THEN** the response is 404

#### Scenario: Read key refused
- **WHEN** a read-only key calls accept, reject, block or unblock
- **THEN** the response is 403 and nothing changes

#### Scenario: Block parity
- **WHEN** a key blocks a user
- **THEN** the effects match the web block

### Requirement: Own profile identity fields

`GET /v1/me` SHALL include `username` and `identityVisibility` with the owner's private fields. `PATCH /v1/me` SHALL remain limited to `name` and `preferredCurrency`; username and visibility are changed only in the web Profile.

#### Scenario: Read own profile
- **WHEN** a read key calls `GET /v1/me`
- **THEN** username and visibility are present

#### Scenario: PATCH ignores username
- **WHEN** a write key sends `username`
- **THEN** it is not changed

### Requirement: Notification ingest route

In addition to the allowlisted routes, `/v1` SHALL expose `POST /v1/notification-models/:id/notifications`. As the single exception to the rule that POST requires write, this route SHALL require the ingest scope. It SHALL pass the shared `/v1` rate limiter and SHALL emit exactly one audit line with operation `notification.ingest` and the run id, without the notification text. Its body is JSON `{ "text": ... }` only. Its behavior is defined by the notification-ingestion capability.

#### Scenario: Ingest scope required
- **WHEN** a write-scoped key posts to the route
- **THEN** the response is 403

#### Scenario: Rate limited
- **WHEN** a caller exceeds the shared `/v1` limit
- **THEN** the response is 429

#### Scenario: Audit line
- **WHEN** a notification is accepted
- **THEN** exactly one audit line is emitted with operation `notification.ingest` and the run id, and it contains no notification text

### Requirement: Credit-card billing route
`GET /v1/accounts/:id/credit-card` SHALL require `read`, reuse the internal controller, service and validation, and return the same body as the internal route. Another user's account, or a non-card account, SHALL return 404. Credit-card configuration and `creditCardKind` SHALL be accepted through the existing account and transaction write routes. The only billing write route is the billing-period update; no payment or statement route SHALL exist.

#### Scenario: Read key reads billing data
- **WHEN** a read key calls `GET /v1/accounts/:id/credit-card` for its own card
- **THEN** the response equals the internal one

#### Scenario: Cross-user
- **WHEN** user A's key requests user B's card
- **THEN** the response is 404

### Requirement: Settlement and reversal routes on /v1

`/v1` SHALL expose, in addition to the existing settlement routes: `POST /v1/debts/settlement-requests/batch`, `POST /v1/settlements/approve/batch`, `POST /v1/debts/:id/settle`, `PUT /v1/shared-expenses/:id`, `POST /v1/settlements/:id/reversal`, `POST /v1/settlement-reversals/:id/approve|reject|cancel` and `GET /v1/settlement-reversals` (`read`); all writes need the `write` scope and are audited. `DELETE /v1/settlements/:id` SHALL hide the settlement for the caller only. Services SHALL be the ones the web app uses; the caller is always the credential's user, wrong-party calls SHALL return 404, and a read key SHALL get 403 on every write route.

#### Scenario: Read key
- **WHEN** a read-only key posts a reversal request
- **THEN** the response is 403 and nothing changes

#### Scenario: Counterparty only
- **WHEN** the requester's key approves their own attempt
- **THEN** the response is 404

#### Scenario: Hide semantics
- **WHEN** the creditor's key deletes an approved settlement
- **THEN** it is hidden for the creditor only and the debt, `paidAmount` and transactions are unchanged

### Requirement: Group member roles

`PATCH /v1/groups/:id/members/:userId` with `{ "role": "admin" | "member" }` SHALL set a member's role, requires `write` scope, and is audited as `group.update_member_role`. Only admins of the group can call it; a non-admin or non-member receives 404. Demoting the last admin, and `DELETE /v1/groups/:id/members/:userId` removing or leaving as the last admin, SHALL return 409 with no change.

#### Scenario: Promote then demote
- **WHEN** an admin promotes a member and later demotes the original admin
- **THEN** both calls succeed and the group keeps one admin

#### Scenario: Last admin
- **WHEN** the only admin demotes themself or leaves
- **THEN** the response is 409 and the membership is unchanged

#### Scenario: Concurrent departures
- **WHEN** two admins of a two-admin group leave at the same time
- **THEN** at most one succeeds and the group keeps an admin

### Requirement: Cashflow report discloses a truncated read
The monthly cashflow report SHALL include `partial`, `true` when more transactions match than the report reads (the oldest rows are used) and `false` otherwise. REST, `/v1` and MCP SHALL expose the same field, and the web app SHALL show a partial-data notice when it is `true`.

#### Scenario: More matches than the cap
- **WHEN** more transactions match than the report cap
- **THEN** `partial` is `true` and the figure is not presented as complete

#### Scenario: Matches equal the cap
- **WHEN** exactly the cap of transactions match
- **THEN** `partial` is `false`

### Requirement: Credit-card billing period write route
`PATCH /v1/accounts/:id/credit-card/periods/:key` SHALL require `write`, reuse the internal schema, controller and service, return the same body, and be audited. A read credential SHALL get 403; another user's or a non-card account SHALL get 404.

#### Scenario: Write key confirms an amount
- **WHEN** a write key patches `statementAmount` on a closed period of its own card
- **THEN** the period is returned as on the web and no transaction is created

#### Scenario: Read key
- **WHEN** a read key calls the route
- **THEN** it gets 403 and nothing changes

### Requirement: Budget progress route
In addition to the allowlisted routes, `/v1` SHALL expose `GET /v1/categories/budgets` with the `read` scope, reusing the internal controller and service.

#### Scenario: Read key
- **WHEN** a read key requests the route
- **THEN** it receives only its owner's budgets

### Requirement: Asset allocation route
In addition to the allowlisted routes, `/v1` SHALL expose `GET /v1/reports/asset-allocation` with the `read` scope, reusing the internal controller and service.

#### Scenario: Read key
- **WHEN** a read key requests the route
- **THEN** it receives only its owner's allocation

### Requirement: Recurring expenses route
In addition to the allowlisted routes, `/v1` SHALL expose `GET /v1/reports/recurring-expenses` with the `read` scope, reusing the internal controller and service.

#### Scenario: Read key
- **WHEN** a read key requests the route
- **THEN** it receives only its owner's items
