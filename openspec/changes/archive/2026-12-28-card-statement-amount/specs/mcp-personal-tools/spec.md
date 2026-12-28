## ADDED Requirements

### Requirement: Credit-card billing period tool

The MCP server SHALL register `update_credit_card_period` only for credentials with `write`, with the same fields, validation and service as the REST route, and audit it as `mcp.update_credit_card_period`. Its description SHALL say the amount is the bank's payment to avoid interest, not the minimum payment, that `null` resets, and that no transaction is created.

#### Scenario: Replace then reset
- **WHEN** a write credential sets `statementAmount` twice and then sends `null`
- **THEN** `get_credit_card` shows the last value and then the calculated figures

#### Scenario: Read credential
- **WHEN** a read credential lists tools
- **THEN** `update_credit_card_period` is absent
