## Context

`DashboardPage` calls `/reports/summary` with no dates and reads `currentBalance`, computed in `reports/services/read.service.ts` as gross income minus gross expenses. `financialOverview.service.ts` already computes net worth with `Decimal`, partial-rate handling and disclosures.

## Decisions

- **Reuse the two existing endpoints.** The web passes `dateFrom`/`dateTo` (first and last local day of the month) and `timeZone` to the summary. All aggregation stays in the API; no new endpoint.
- **Net worth, not summed account balances.** A balance total would need a new backend field and a third balance definition. The overview also computes the savings rate, which the Dashboard ignores; accepted cost.
- **Leave `currentBalance` in the contract.** It is public on `/v1` and MCP `get_report`; removing or redefining it would be a breaking change unrelated to this fix. Document what it is.
- **Share, do not copy:** move `useFinancialOverview` to `src/hooks/` and `DISCLOSURE_TEXT` to `src/utils/`.
- **Parity:** REST, `/v1` and MCP summary all call `getSummaryReport`, so their behaviour is unchanged. `financial-overview` is web-only today and stays so.

## Risks

- A new month shows zeros until something is recorded. The period label makes that truthful.
- One unavailable exchange rate fails the whole summary (existing behaviour). The Dashboard now shows an error instead of zeros.
