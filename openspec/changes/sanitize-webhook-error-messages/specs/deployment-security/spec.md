## ADDED Requirements

### Requirement: Persisted webhook failures carry no error messages

The API SHALL store a failed provider webhook event's error only as a sanitized summary (error name and code). It SHALL NOT persist the error's message or stack.

#### Scenario: Prisma unique-constraint error while processing a webhook
- **WHEN** processing a Syncfy webhook event fails with a Prisma P2002 error whose message contains an email address
- **THEN** the event is marked `failed` with `errorMessage` equal to the error name and `P2002`, without the email address
