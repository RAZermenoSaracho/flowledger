## MODIFIED Requirements

### Requirement: No time-based freshness rules

The time elapsed since a valuation's last update SHALL NOT, on its own, cause any of the following:
- a stale flag, badge, warning color, or status change;
- invalidation of the value or its exclusion from totals;
- a disclosure.

There SHALL be no expiration timer or freshness setting that invalidates a value.

**Exception, for stock and ETF market quotes only (`security-holding-prices`):** a quote MAY be flagged stale when either condition holds:
- the most recent provider attempt failed;
- the provider reported the market open while returning a quote older than twice the configured refresh interval.

**Exception, for Binance crypto prices (`crypto-holding-prices`):** a price SHALL be flagged stale once its price list is older than twice the list's refresh interval (two minutes).

A stale quote SHALL still count in totals. Elapsed time since the last check never marks it stale on its own.

#### Scenario: Very old valuation
- **WHEN** a manual valuation was last updated a year ago
- **THEN** it counts like any other known valuation, and the only sign of its age is its last-updated time

#### Scenario: Failed stock refresh
- **WHEN** the latest refresh of a stock quote failed
- **THEN** the quote keeps its value and times, still counts in totals, and is flagged stale
