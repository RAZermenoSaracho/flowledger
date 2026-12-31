import { screen } from "@testing-library/react";
import type { AssetAllocationReport } from "@flowledger/shared";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { formatValuationTime } from "../../../../utils/dateTime";
import { AssetAllocationSection } from "../AssetAllocationSection";

const report: AssetAllocationReport = {
  currency: "USD",
  total: 1000,
  partial: false,
  rows: [
    { kind: "crypto", value: 750, percent: 75 },
    { kind: "etf", value: 250, percent: 25 }
  ],
  excluded: [],
  stale: [],
  negativeCash: [],
  accountsWithoutHoldings: [],
  oldestPriceAt: null
};

function renderWith(body: Partial<AssetAllocationReport>) {
  server.use(
    http.get("http://localhost:4000/reports/asset-allocation", ({ request }) =>
      HttpResponse.json({ ...report, ...body, currency: new URL(request.url).searchParams.get("currency") })
    )
  );
  renderWithProviders(<AssetAllocationSection currency="USD" />);
}

describe("AssetAllocationSection", () => {
  it("shows each kind with its value and share, labelled as a current estimate", async () => {
    renderWith({});

    expect(await screen.findByText("Crypto")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Holdings and cash, current estimate" })).toBeInTheDocument();
    expect(screen.getByText("$750.00")).toBeInTheDocument();
    expect(screen.getByText("75%")).toBeInTheDocument();
    expect(screen.getByText("ETF")).toBeInTheDocument();
    expect(screen.getByText("$1,000.00")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("says which prices are used and dates the oldest one", async () => {
    renderWith({ oldestPriceAt: "2026-03-02T15:30:00.000Z" });

    expect(
      await screen.findByText(`Oldest price used: ${formatValuationTime("2026-03-02T15:30:00.000Z")}.`)
    ).toBeInTheDocument();
    expect(screen.getByText(/latest stored or entered prices/)).toBeInTheDocument();
    expect(screen.queryByText(/today’s|today's/)).not.toBeInTheDocument();
  });

  it("shows a share that rounds to zero as under 1%", async () => {
    renderWith({
      rows: [
        { kind: "crypto", value: 1000, percent: 100 },
        { kind: "fiat", value: 0.01, percent: 0 }
      ]
    });

    expect(await screen.findByText("<1%")).toBeInTheDocument();
    expect(screen.queryByText("0%")).not.toBeInTheDocument();
  });

  it("names what a partial total leaves out, outdated prices and accounts without holdings", async () => {
    renderWith({
      partial: true,
      excluded: ["Broker · XYZ"],
      stale: [{ name: "Broker · AAA", asOf: "2026-11-10T10:00:00.000Z" }],
      accountsWithoutHoldings: ["Wallet"]
    });

    expect(await screen.findByText(/Partial total\. Price unavailable: Broker · XYZ/)).toBeInTheDocument();
    expect(screen.getByText(/Price not current.*Broker · AAA \(2026\/11\/\d\d \d\d:\d\d\)/)).toBeInTheDocument();
    expect(screen.getByText(/No holdings or cash recorded in.*Wallet/)).toBeInTheDocument();
  });

  it("shows an empty state without percentages when there are no holdings", async () => {
    renderWith({ total: 0, rows: [] });

    expect(await screen.findByText(/No holdings or cash yet/)).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it("says when the report could not be loaded", async () => {
    server.use(
      http.get("http://localhost:4000/reports/asset-allocation", () => new HttpResponse(null, { status: 500 }))
    );
    renderWithProviders(<AssetAllocationSection currency="USD" />);

    expect(await screen.findByRole("alert")).toHaveTextContent("could not be loaded");
  });

  it("names accounts whose negative cash is left out", async () => {
    renderWith({ partial: true, negativeCash: ["Broker"] });
    expect(await screen.findByText(/Negative cash is not in these figures: Broker/)).toBeInTheDocument();
    expect(screen.queryByText(/Price unavailable/)).not.toBeInTheDocument();
  });
});
