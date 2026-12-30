## ADDED Requirements

### Requirement: Group currency setting
A group SHALL have an optional currency, shown on the General tab and settable only by group admins on the web, REST, `/v1` and MCP, validated by the shared currency schema. It SHALL start unset. Changing it SHALL NOT modify any transaction, debt, settlement or stored limit, and the web form SHALL say which limits stop counting before saving.

#### Scenario: Non-admin
- **WHEN** a non-admin member changes the currency
- **THEN** the response is not found and nothing changes

#### Scenario: Warning before saving
- **WHEN** an admin picks another currency while limits exist
- **THEN** the form says how many limits will not count until re-entered

### Requirement: Group currency is the default for group figures
The Group summary, and a report filtered to exactly one group of the caller, SHALL use the group currency when set, unless the report request names a currency. Every other report, and debts and settlements, SHALL be unchanged.

#### Scenario: One group selected
- **WHEN** a member whose preference is USD filters a report to one MXN group without naming a currency
- **THEN** the report is in MXN on the web, REST, `/v1` and MCP

#### Scenario: Several groups
- **WHEN** two groups are selected
- **THEN** the report is in the caller's preferred currency
