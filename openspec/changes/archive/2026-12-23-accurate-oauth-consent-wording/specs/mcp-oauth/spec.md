## MODIFIED Requirements

### Requirement: Consent page
The SPA SHALL provide `/oauth/authorize` outside the application layout showing the app name, redirect host, "Signed in as <email>" with a "Not you?" action that signs out and returns to the same consent URL, a permission list (read always; an unticked write checkbox only when write was requested; both labels SHALL describe everything the scope allows, and the write label SHALL say it includes permanent deletions), a lifetime radio group (1 day, 1 month default, 1 year, Never with a visible warning), and Allow and Deny buttons. The page SHALL refuse to render its actions when displayed inside a frame. The page SHALL be served with `frame-ancestors 'none'` and `X-Frame-Options: DENY`.

#### Scenario: Default state
- **WHEN** the page loads for a client that requested write
- **THEN** the write checkbox is unticked and the lifetime is 1 month

#### Scenario: Framed
- **WHEN** the page is loaded inside an iframe
- **THEN** no Allow or Deny control is shown

#### Scenario: Context load fails
- **WHEN** the request is expired or invalid
- **THEN** the page shows an error and no Allow button

#### Scenario: Write wording matches the scope
- **WHEN** the page loads for a client that requested write
- **THEN** the write label says the app can create, edit and permanently delete records and accounts; share expenses and request, approve or reverse settlements, which can affect other people's balances; manage groups and blocked users; and create, install and publish notification models

#### Scenario: Read wording matches the scope
- **WHEN** the page loads
- **THEN** the read label names categories, bank imports, blocked users, and notification models with the message text they captured
