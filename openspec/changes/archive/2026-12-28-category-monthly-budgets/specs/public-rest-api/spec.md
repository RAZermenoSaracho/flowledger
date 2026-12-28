## ADDED Requirements

### Requirement: Budget progress route
In addition to the allowlisted routes, `/v1` SHALL expose `GET /v1/categories/budgets` with the `read` scope, reusing the internal controller and service.

#### Scenario: Read key
- **WHEN** a read key requests the route
- **THEN** it receives only its owner's budgets
