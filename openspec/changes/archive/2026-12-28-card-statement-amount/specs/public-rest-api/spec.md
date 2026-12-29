## ADDED Requirements

### Requirement: Credit-card billing period write route
`PATCH /v1/accounts/:id/credit-card/periods/:key` SHALL require `write`, reuse the internal schema, controller and service, return the same body, and be audited. A read credential SHALL get 403; another user's or a non-card account SHALL get 404.

#### Scenario: Write key confirms an amount
- **WHEN** a write key patches `statementAmount` on a closed period of its own card
- **THEN** the period is returned as on the web and no transaction is created

#### Scenario: Read key
- **WHEN** a read key calls the route
- **THEN** it gets 403 and nothing changes

## MODIFIED Requirements

### Requirement: Credit-card billing route
`GET /v1/accounts/:id/credit-card` SHALL require `read`, reuse the internal controller, service and validation, and return the same body as the internal route. Another user's account, or a non-card account, SHALL return 404. Credit-card configuration and `creditCardKind` SHALL be accepted through the existing account and transaction write routes. The only billing write route is the billing-period update; no payment or statement route SHALL exist.

#### Scenario: Read key reads billing data
- **WHEN** a read key calls `GET /v1/accounts/:id/credit-card` for its own card
- **THEN** the response equals the internal one

#### Scenario: Cross-user
- **WHEN** user A's key requests user B's card
- **THEN** the response is 404
