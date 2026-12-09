## ADDED Requirements

### Requirement: Error logs carry no error messages or request data

The API SHALL log unexpected errors only as a sanitized summary (error name, codes, HTTP status, caller context and stack frames). It SHALL NOT log an error's message, Prisma `meta`, `cause` or request or response bodies.

#### Scenario: Prisma unique-constraint error
- **WHEN** an unexpected Prisma P2002 error whose message contains an email address is logged
- **THEN** the log output contains the error name and code `P2002` and does not contain the email address or `meta`

#### Scenario: Multi-line error message
- **WHEN** an error with a multi-line message is logged
- **THEN** only stack frame lines appear, none of the message lines
