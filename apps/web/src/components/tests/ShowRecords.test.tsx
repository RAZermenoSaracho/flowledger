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
  from: "USD",
  summed: "10",
  counted: "185",
  applied: false,
  rate: "18.5",
  rateAsOf: null,
  outdated: false,
  transactionId: "t1"
};
const empty = { subtotal: "0", partial: false, rounding: "0", count: 0, currencies: [], rows: [] };
const usd = { currency: "USD", amount: "10", converted: "185", rate: "18.5", rateAsOf: null, outdated: false };
const none = { settlements: { count: 0, rows: [] } };

describe("ShowRecords", () => {
  it("loads on demand and shows each line's records, rate and how many of them", async () => {
    const limits: (string | null)[] = [];
    server.use(
      http.get("http://localhost:4000/reports/category-records", ({ request }) => {
        limits.push(new URL(request.url).searchParams.get("limit"));
        return HttpResponse.json({
          ...none,
          scope: "you",
          rounding: "0",
          currency: "MXN",
          total: "185",
          partial: true,
          excluded: ["USD"],
          lines: [
            { key: "expenses", subtotal: "185", partial: false, rounding: "0", count: 2, currencies: [usd], rows: [row] },
            { key: "refunds", ...empty },
            { key: "othersShares", ...empty },
            {
              key: "ownShares",
              subtotal: null,
              partial: true,
              rounding: "0",
              count: 1,
              currencies: [{ ...usd, converted: null, rate: null }],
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
    expect(screen.getByText("$10.00 at rate 18.5, date unknown = MX$185.00")).toBeInTheDocument();
    expect(screen.getByText("Approximately MX$185.00")).toBeInTheDocument();
    expect(screen.getByText("$10.00: no exchange rate, not included")).toBeInTheDocument();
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
          ...none,
          scope: "group",
          currency: "MXN",
          total: "285.01",
          rounding: "0.01",
          partial: false,
          lines: [
            { key: "expenses", subtotal: "185", partial: false, rounding: "-0.01", count: 1, currencies: [], rows: [row] },
            { key: "otherMembers", subtotal: "100", partial: false, rounding: "0", count: null, currencies: [], rows: [] }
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

  it("lists the settlement records left out", async () => {
    server.use(
      http.get("http://localhost:4000/reports/category-records", () =>
        HttpResponse.json({
          scope: "you",
          currency: "MXN",
          total: "10",
          rounding: "0",
          partial: false,
          settlements: { count: 1, rows: [{ transactionId: "s1", name: "Paid back", date: "2026-12-02T12:00:00.000Z", amount: "400", currency: "USD" }] },
          lines: []
        })
      )
    );
    renderWithProviders(<ShowRecords label="Food" query={{ categoryId: "c1" }} scope="category-budgets" />);

    await userEvent.click(screen.getByRole("button", { name: "How is Food calculated?" }));

    expect(await screen.findByText("Settlement, not counted: 1")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Paid back" })).toHaveAttribute("href", "/transactions/s1");
  });

  it("explains an account balance: opening history, lines, cash and each holding", async () => {
    server.use(
      http.get("http://localhost:4000/accounts/a1/breakdown", () =>
        HttpResponse.json({
          ...none,
          scope: "account",
          currency: "USD",
          total: "1600",
          rounding: "0",
          partial: true,
          cash: "1300",
          cashRounding: "0",
          lines: [
            { key: "opening", subtotal: "500", partial: false, rounding: "0", count: null, currencies: [], rows: [] },
            {
              key: "transfersIn",
              subtotal: "800",
              partial: false,
              rounding: "0",
              count: 1,
              currencies: [],
              rows: [{ ...row, currency: "USD", from: "USD", summed: "800", counted: "800", rate: null, note: "Fee of 2 USD recorded" }]
            }
          ],
          holdings: [
            { id: "h1", label: "Flat", quantity: "2", unitPrice: "100", priceCurrency: "EUR", pricedAt: null, rate: "1.25", rateAsOf: null, outdated: false, value: "250.00", missingReason: null },
            { id: "h2", label: "AAPL", quantity: "2", unitPrice: null, priceCurrency: null, pricedAt: null, rate: null, rateAsOf: null, outdated: false, value: null, missingReason: "price_unavailable" }
          ]
        })
      )
    );
    renderWithProviders(<ShowRecords label="the balance" query={{ accountId: "a1" }} scope="accounts" openingNote={<p>Edited once</p>} />);

    await userEvent.click(screen.getByRole("button", { name: "How is the balance calculated?" }));

    expect(await screen.findByText(/^Opening balance:/)).toHaveTextContent("$500.00");
    expect(screen.getByText("Edited once")).toBeInTheDocument();
    expect(screen.getByText(/^Transfers in:/)).toHaveTextContent("$800.00");
    expect(screen.getByText("Fee of 2 USD recorded")).toBeInTheDocument();
    expect(screen.getByText(/^Cash:/)).toHaveTextContent("$1,300.00");
    expect(screen.getByText(/^Flat:/)).toHaveTextContent("Flat: 2 × €100.00, rate 1.25, date unknown = $250.00");
    expect(screen.getByText(/^AAPL:/)).toHaveTextContent("Unknown (price unavailable)");
  });

  it("shows an amount without an account amount as unknown and counts it on the line and at the total", async () => {
    server.use(
      http.get("http://localhost:4000/accounts/a1/breakdown", () =>
        HttpResponse.json({
          ...none,
          scope: "account",
          currency: "USD",
          total: "6",
          rounding: "0",
          partial: true,
          uncounted: 2,
          lines: [{ key: "moneyIn", subtotal: null, partial: true, uncounted: 2, rounding: "0", count: 2, currencies: [], rows: [{ ...row, from: "USD", summed: null, counted: null, note: "No account amount recorded: not in the balance" }] }]
        })
      )
    );
    renderWithProviders(<ShowRecords label="the balance" query={{ accountId: "a1" }} scope="accounts" />);

    await userEvent.click(screen.getByRole("button", { name: "How is the balance calculated?" }));

    expect((await screen.findByText(/^Money in:/)).textContent).toBe("Money in: Unknown · 2 records not counted: no account amount");
    expect(screen.getByText("2 records not counted: no account amount")).toBeInTheDocument();
    expect(screen.getByText("No account amount recorded: not in the balance")).toBeInTheDocument();
    expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
  });
});
