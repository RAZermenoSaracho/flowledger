## ADDED Requirements

### Requirement: Tool listing is total
`tools/list` SHALL succeed and describe every registered tool for each credential; a tool input that cannot be expressed as JSON Schema SHALL NOT be registered.

#### Scenario: List all tools
- **WHEN** a client with a write credential calls `tools/list`
- **THEN** every registered tool is returned with an input schema, including `update_holdings`

#### Scenario: Create notification model from rules
- **WHEN** `create_notification_model` is called with `name` and `rules` and no `code`
- **THEN** the model is created and no code-versus-rules conflict is reported
