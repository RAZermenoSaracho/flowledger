## ADDED Requirements

### Requirement: Outdated price disclosure
The overview SHALL disclose `stale_prices` when a holding counted in net worth is valued from a market quote marked stale, and every screen showing net worth SHALL say that it includes an outdated price. The figure SHALL NOT change.

#### Scenario: A counted quote is stale
- **WHEN** a holding counted in net worth is valued from a stale quote
- **THEN** the overview contains `stale_prices` and the Dashboard and Profile say that net worth includes an outdated price

#### Scenario: Prices are current
- **WHEN** no counted holding is valued from a stale quote, including when a manual price overrides a stale quote
- **THEN** no outdated-price message appears
