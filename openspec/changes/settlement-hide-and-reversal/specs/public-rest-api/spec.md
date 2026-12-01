## ADDED Requirements

### Requirement: Settlement and reversal routes on /v1

`/v1` SHALL expose, in addition to the existing settlement routes: `POST /v1/debts/settlement-requests/batch`, `POST /v1/settlements/approve/batch`, `POST /v1/debts/:id/settle`, `PUT /v1/shared-expenses/:id`, `POST /v1/settlements/:id/reversal`, `GET /v1/settlements/:id/reversal-preview` (`read`), `POST /v1/settlement-reversals/:id/approve|reject|cancel` and `GET /v1/settlement-reversals` (`read`); all writes need the `write` scope and are audited. `DELETE /v1/settlements/:id` SHALL hide the settlement for the caller only. Services SHALL be the ones the web app uses; the caller is always the credential's user, wrong-party calls SHALL return 404, and a read key SHALL get 403 on every write route.

#### Scenario: Read key
- **WHEN** a read-only key posts a reversal request
- **THEN** the response is 403 and nothing changes

#### Scenario: Counterparty only
- **WHEN** the requester's key approves their own attempt
- **THEN** the response is 404

#### Scenario: Hide semantics
- **WHEN** the creditor's key deletes an approved settlement
- **THEN** it is hidden for the creditor only and the debt, `paidAmount` and transactions are unchanged
