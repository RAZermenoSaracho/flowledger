import { screen } from "@testing-library/react";
import type { RecurringExpensesReport } from "@flowledger/shared";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { RecurringExpensesSection } from "../RecurringExpensesSection";

const URL_PATTERN = "http://localhost:4000/reports/recurring-expenses";

const item = {
  name: "Netflix",
  category: "Streaming",
  currency: "USD",
  amount: 15,
  occurrences: 4,
  lastDate: "2026-11-05",
  inEstimate: true
};

function renderWith(body: Partial<RecurringExpensesReport>) {
  server.use(
    http.get(URL_PATTERN, () =>
      HttpResponse.json({
        currency: "USD",
        monthlyEstimate: 15,
        partial: false,
        excluded: [],
        disclosures: [],
        truncated: false,
        items: [item],
        ...body
      })
    )
  );
  renderWithProviders(<RecurringExpensesSection currency="USD" />);
}

describe("RecurringExpensesSection", () => {
  it("lists the items with an estimated monthly total and the matching rule", async () => {
    renderWith({ monthlyEstimate: 20 });

    expect(await screen.findByText("Netflix")).toBeInTheDocument();
    expect(screen.getByText(/Estimated from your history/)).toBeInTheDocument();
    expect(screen.getByText(/at least 3 times, 25 to 35 days apart/)).toBeInTheDocument();
    expect(screen.getByText(/About \$20\.00 per month/)).toBeInTheDocument();
    expect(screen.getByText("$15.00")).toBeInTheDocument();
    expect(screen.getByText(/Streaming · 4 times · last 2026-11-05/)).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("says full amounts are shown and which filters do not apply", async () => {
    renderWith({});

    expect(await screen.findByText("Netflix")).toBeInTheDocument();
    expect(screen.getByText(/Full amounts are shown, shared expenses included/)).toBeInTheDocument();
    expect(screen.getByText(/Gross\/Net, date, group and category filters do not apply/)).toBeInTheDocument();
  });

  it("lists two series of the same name without a duplicate key", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    renderWith({ items: [item, { ...item, amount: 200 }] });

    expect(await screen.findByText("$200.00")).toBeInTheDocument();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("names the currencies left out of a partial total and says when history was cut", async () => {
    renderWith({
      partial: true,
      excluded: ["XYZ"],
      disclosures: ["rates_missing", "stale_prices"],
      truncated: true,
      items: [{ ...item, name: "Host", currency: "XYZ", inEstimate: false }]
    });

    expect(await screen.findByText("Partial total. Price unavailable: XYZ")).toBeInTheDocument();
    expect(screen.getByText(/price that is not current/)).toBeInTheDocument();
    expect(screen.getByText(/only the newest were read/)).toBeInTheDocument();
  });

  it("explains the rule when nothing qualifies", async () => {
    renderWith({ items: [], monthlyEstimate: 0 });

    expect(await screen.findByText(/No monthly expenses found/)).toBeInTheDocument();
    expect(screen.queryByText(/per month/)).not.toBeInTheDocument();
  });

  it("says when the list could not be loaded", async () => {
    server.use(http.get(URL_PATTERN, () => new HttpResponse(null, { status: 500 })));
    renderWithProviders(<RecurringExpensesSection currency="USD" />);

    expect(await screen.findByRole("alert")).toHaveTextContent("could not be loaded");
  });
});
