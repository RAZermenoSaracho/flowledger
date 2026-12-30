import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AuthProvider } from "../../../hooks/useAuth";
import { server } from "../../../tests/mocks/server";
import { recordBackState } from "../../../utils/recordPager";
import { ReportsPage } from "../ReportsPage";

const API_URL = "http://localhost:4000";

function mockReports() {
  const json = (path: string, body: object) => http.get(`${API_URL}${path}`, () => HttpResponse.json(body));
  const empty = { subtotal: "0", partial: false, rounding: "0", count: 0, currencies: [], rows: [] };
  server.use(
    http.post(`${API_URL}/auth/refresh`, () => new HttpResponse(null, { status: 401 })),
    json("/categories", { categories: [] }),
    json("/groups", { groups: [] }),
    json("/currencies", { currencies: [], fiat: [], crypto: [] }),
    json("/reports/summary", { summary: {}, currency: "USD" }),
    json("/reports/by-category", {
      expenseCategories: [
        { categoryId: "c1", displayName: "Food", type: "expense", fill: "#000000", displayTotal: 5, chartTotal: 5, reimbursementTotal: 0, grossExpenseTotal: 5, netExpenseTotal: 5 }
      ],
      incomeCategories: [],
      currency: "USD"
    }),
    json("/reports/monthly-cashflow", { cashflow: [], currency: "USD" }),
    json("/reports/asset-allocation", { currency: "USD", total: 0, partial: false, rows: [], excluded: [], stale: [], accountsWithoutHoldings: [], oldestPriceAt: null }),
    json("/reports/recurring-expenses", { currency: "USD", monthlyEstimate: 0, partial: false, truncated: false, items: [] }),
    json("/reports/category-records", {
      scope: "you",
      rounding: "0",
      reconciled: true,
      settlements: { count: 0, rows: [] },
      currency: "USD",
      total: "5",
      partial: false,
      lines: [
        {
          key: "expenses",
          subtotal: "5",
          partial: false,
          count: 1,
          rounding: "0",
          currencies: [],
          rows: [{ id: "t1", name: "Dinner", date: "2026-12-01T18:00:00.000Z", amount: "5", currency: "USD", from: "USD", summed: "5", counted: "5", applied: false, rate: null, rateAsOf: null, outdated: false, transactionId: "t1" }]
        },
        { key: "refunds", ...empty },
        { key: "othersShares", ...empty },
        { key: "ownShares", ...empty }
      ]
    })
  );
}

async function openRecords() {
  mockReports();
  const router = createMemoryRouter(
    [
      { path: "/reports", element: <ReportsPage /> },
      { path: "*", element: <p>A record</p> }
    ],
    { initialEntries: ["/reports"] }
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>
  );
  await userEvent.click(await screen.findByRole("button", { name: "How is Food calculated?" }));
  await userEvent.click(await screen.findByText("Your expenses:", { exact: false }));
  // The history entry is written after the line opens; a link clicked sooner would carry the panel as it was.
  await waitFor(() => expect(JSON.stringify(router.state.location.state)).toContain('"lines":["expenses"]'));
  await userEvent.click(screen.getByRole("link", { name: "Dinner" }));
  await screen.findByText("A record");
  return router;
}

const reopened = async () => {
  expect(await screen.findByRole("button", { name: "Hide how Food is calculated" })).toBeInTheDocument();
  expect((await screen.findByRole("link", { name: "Dinner" })).closest("details")).toHaveAttribute("open");
};

describe("returning to Reports", () => {
  it("keeps what was open after browser Back", async () => {
    const router = await openRecords();

    await act(() => router.navigate(-1));

    await reopened();
  });

  it("keeps it through the record's own Back link", async () => {
    const router = await openRecords();

    // What FormView hands its back link for the state the record was opened with.
    await act(() => router.navigate("/reports", { state: recordBackState(router.state.location.state) }));

    await reopened();
  });
});
