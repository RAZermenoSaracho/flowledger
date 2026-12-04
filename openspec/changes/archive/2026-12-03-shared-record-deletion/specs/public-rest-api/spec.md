## MODIFIED Requirements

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
