## Why

The Dashboard monthly cashflow chart renders raw numbers on its Y axis, so large values (for example 1234567) overflow the chart's left edge. The Reports monthly cashflow chart already formats ticks compactly.

## What Changes

- The Dashboard cashflow chart Y axis uses the compact money formatter in the viewer's currency, with the same width, margins and font size as the Reports chart.
- No API, data or contract change.

## Capabilities

### New Capabilities
- `dashboard`: compact money Y-axis labels on the Dashboard monthly cashflow chart that never overflow at large values.

## Impact

`apps/web/src/pages/Dashboard/DashboardPage.tsx` and its test. Odoo #137.
