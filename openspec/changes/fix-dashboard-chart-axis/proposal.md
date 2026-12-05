## Why

The Dashboard monthly cashflow chart renders raw numbers on its Y axis, so large values (for example 1234567) overflow the chart's left edge. The Reports monthly cashflow chart already formats ticks compactly.

## What Changes

- The Dashboard cashflow chart Y axis uses the compact money formatter in the viewer's currency, with the same width, margins and font size as the Reports chart.
- No API, data or contract change.

## Capabilities

### Modified Capabilities
- `financial-overview`: adds a compact money Y-axis label requirement for Dashboard and Reports charts (closest existing capability; none owns the dashboard).

## Impact

`apps/web/src/pages/Dashboard/DashboardPage.tsx` and its test. Odoo #137.
