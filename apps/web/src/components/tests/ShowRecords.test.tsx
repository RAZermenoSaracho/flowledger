import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../tests/mocks/server";
import { renderWithProviders } from "../../tests/utils/renderWithProviders";
import { ShowRecords } from "../ShowRecords";

const row = {
  id: "t1",
  name: "Dinner",
  date: "2026-12-01T18:00:00.000Z",
  amount: "10",
  currency: "USD",
  counted: "185",
  applied: false,
  rate: "18.5",
  rateAsOf: null,
  outdated: false,
  transactionId: "t1"
};
const empty = { subtotal: "0", partial: false, rounding: "0", count: 0, rows: [] };

describe("ShowRecords", () => {
  it("loads on demand and shows each line's records, rate and how many of them", async () => {
    const limits: (string | null)[] = [];
    server.use(
      http.get("http://localhost:4000/reports/category-records", ({ request }) => {
        limits.push(new URL(request.url).searchParams.get("limit"));
        return HttpResponse.json({
          scope: "you",
          rounding: "0",
          currency: "MXN",
          total: "185",
          partial: true,
          excluded: ["USD"],
          lines: [
            { key: "expenses", subtotal: "185", partial: false, rounding: "0", count: 2, rows: [row] },
            { key: "refunds", ...empty },
            { key: "othersShares", ...empty },
            {
              key: "ownShares",
              subtotal: null,
              partial: true,
              rounding: "0",
              count: 1,
              rows: [{ ...row, id: "s1", name: "Trip", counted: null, rate: null, transactionId: undefined, sharedExpenseId: "se-1" }]
            }
          ]
        });
      })
    );
    renderWithProviders(<ShowRecords label="Food" query={{ categoryId: "c1", currency: "MXN" }} scope="category-budgets" />);
    expect(limits).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "How is Food calculated?" }));
    expect(await screen.findByRole("link", { name: "Dinner" })).toHaveAttribute("href", "/transactions/t1");
    expect(screen.getByRole("link", { name: "Trip" })).toHaveAttribute("href", "/debts/shared-expenses/se-1");
    expect(screen.getByText("Rate 18.5, date unknown")).toBeInTheDocument();
    expect(screen.getByText("No exchange rate: not included")).toBeInTheDocument();
    expect(screen.getByText(/^1 of 2/)).toBeInTheDocument();
    expect(screen.getByText("Unknown", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText(/Partial total. Price unavailable: USD/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(limits).toEqual(["20", "40"]);
  });

  it("shows the rounding difference, and other members' records as an amount that cannot be opened", async () => {
    server.use(
      http.get("http://localhost:4000/reports/category-records", ({ request }) => {
        expect(new URL(request.url).searchParams.get("scope")).toBe("group");
        return HttpResponse.json({
          scope: "group",
          currency: "MXN",
          total: "285.01",
          rounding: "0.01",
          partial: false,
          lines: [
            { key: "expenses", subtotal: "185", partial: false, rounding: "-0.01", count: 1, rows: [row] },
            { key: "otherMembers", subtotal: "100", partial: false, rounding: "0", count: null, rows: [] }
          ]
        });
      })
    );
    renderWithProviders(<ShowRecords label="Food" query={{ categoryId: "c1", scope: "group" }} scope="category-budgets" />);

    await userEvent.click(screen.getByRole("button", { name: "How is Food calculated?" }));

    expect(await screen.findByText(/Counts the whole group/)).toBeInTheDocument();
    expect(screen.getByText(/Other members' records:/).closest("details")).toBeNull();
    expect(screen.getAllByText(/^Rounding:/).map((node) => node.textContent)).toEqual(["Rounding: -MX$0.01", "Rounding: MX$0.01"]);
  });
});
