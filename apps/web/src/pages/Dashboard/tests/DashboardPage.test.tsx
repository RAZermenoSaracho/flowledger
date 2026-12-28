import { cloneElement, type ReactElement } from "react";
import { screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../tests/utils/renderWithProviders";
import { server } from "../../../tests/mocks/server";
import { DashboardPage } from "../DashboardPage";

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) =>
      cloneElement(children, { width: 800, height: 300 })
  };
});

const API_URL = "http://localhost:4000";

const OVERVIEW = {
  currency: "USD",
  netWorth: {
    status: "ok",
    total: 7500,
    accounts: 7000,
    owedToMe: 900,
    iOwe: 400,
    partial: false,
    excluded: [],
    awaitingAcceptance: 0
  },
  savingsRate: { status: "no_data", month: "2026-11" },
  disclosures: []
};

function mockBaseline() {
  server.use(
    http.get(`${API_URL}/reports/financial-overview`, () => HttpResponse.json(OVERVIEW)),
    http.get(`${API_URL}/reports/summary`, () =>
      HttpResponse.json({
        summary: {
          totalIncome: 1000,
          totalGrossIncome: 1000,
          totalNetIncome: 1000,
          totalExpenses: 400,
          totalGrossExpenses: 400,
          totalExpenseReimbursements: 0,
          totalNetExpenses: 400,
          currentBalance: 600,
          reportIncome: 1000,
          reportExpenses: 400,
          reportBalance: 600
        },
        currency: "USD"
      })
    ),
    http.get(`${API_URL}/reports/monthly-cashflow`, () =>
      HttpResponse.json({
        cashflow: [{ month: "2024-01", income: 1000, expenses: 400 }],
        currency: "USD"
      })
    ),
    http.get(`${API_URL}/transactions`, () =>
      HttpResponse.json({
        data: [
          { id: "t1", name: "Paycheck", amount: "1000", executionCurrency: "USD", type: "income" },
          { id: "t2", name: "Groceries", amount: "42.5", executionCurrency: "USD", type: "expense" }
        ],
        meta: {}
      })
    )
  );
}

describe("DashboardPage", () => {
  it("shows loading states and no placeholder zeros before the data arrives", () => {
    mockBaseline();
    renderWithProviders(<DashboardPage />, { withAuth: true });

    expect(screen.getByText("Total income")).toBeInTheDocument();
    expect(screen.getByText("Total income").parentElement).toHaveTextContent("Loading...");
    expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
  });

  it("shows an error per block and no zeros when requests fail", async () => {
    mockBaseline();
    const fail = () => HttpResponse.json({ message: "no" }, { status: 500 });
    server.use(
      http.get(`${API_URL}/reports/summary`, fail),
      http.get(`${API_URL}/reports/financial-overview`, fail),
      http.get(`${API_URL}/reports/monthly-cashflow`, fail),
      http.get(`${API_URL}/transactions`, fail)
    );
    renderWithProviders(<DashboardPage />, { withAuth: true });

    expect(await screen.findByText("Net worth could not be loaded.")).toBeInTheDocument();
    expect(await screen.findByText("Cashflow could not be loaded.")).toBeInTheDocument();
    expect(await screen.findByText("Recent activity could not be loaded.")).toBeInTheDocument();
    expect(screen.getByText("Total income").parentElement).toHaveTextContent("Could not be loaded.");
    expect(screen.getByText("Net expenses").parentElement).toHaveTextContent("Could not be loaded.");
    expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
  });

  it("requests the current month of the active time zone and names it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // Already March in the Pacific zone, still February in UTC.
    vi.setSystemTime(new Date("2028-02-29T12:00:00Z"));
    const originalTz = process.env.TZ;
    process.env.TZ = "Pacific/Kiritimati";
    try {
      mockBaseline();
      let params: URLSearchParams | undefined;
      server.use(
        http.get(`${API_URL}/reports/summary`, ({ request }) => {
          params = new URL(request.url).searchParams;
          return HttpResponse.json({ message: "no" }, { status: 500 });
        })
      );
      renderWithProviders(<DashboardPage />, { withAuth: true });

      await waitFor(() => expect(params).toBeDefined());
      expect(Object.fromEntries(params!)).toEqual({
        dateFrom: "2028-03-01",
        dateTo: "2028-03-31",
        timeZone: "Pacific/Kiritimati"
      });
      expect(screen.getAllByText("March 2028")).toHaveLength(2);
      expect(screen.getByText(/converted at current rates/i)).toBeInTheDocument();
    } finally {
      process.env.TZ = originalTz;
      vi.useRealTimers();
    }
  });

  it("renders the month's figures and the estimated net worth instead of a cash balance", async () => {
    mockBaseline();
    renderWithProviders(<DashboardPage />, { withAuth: true });

    await waitFor(() => expect(screen.getByText("Total income").parentElement).toHaveTextContent("$1,000.00"));
    expect(await screen.findByText("$7,500.00")).toBeInTheDocument();
    expect(screen.getByText("Net worth (estimate)")).toBeInTheDocument();
    expect(screen.queryByText("Current balance")).not.toBeInTheDocument();
    expect(screen.queryByText("$600.00")).not.toBeInTheDocument();
    expect(screen.queryByText(/partial/i)).not.toBeInTheDocument();
  });

  it("labels an incomplete net worth and names what was left out", async () => {
    mockBaseline();
    server.use(
      http.get(`${API_URL}/reports/financial-overview`, () =>
        HttpResponse.json({
          ...OVERVIEW,
          netWorth: { ...OVERVIEW.netWorth, partial: true, excluded: ["Wallet · XYZ"], awaitingAcceptance: 2 },
          disclosures: ["rates_missing", "past_month_current_rates"]
        })
      )
    );
    renderWithProviders(<DashboardPage />, { withAuth: true });

    expect(await screen.findByText(/Partial: excluded for a missing price or exchange rate: Wallet · XYZ/)).toBeInTheDocument();
    expect(screen.getByText("2 awaiting acceptance (not counted)")).toBeInTheDocument();
    expect(screen.getByText("Some items have no price or exchange rate and are excluded.")).toBeInTheDocument();
    expect(screen.queryByText(/Last month's amounts/)).not.toBeInTheDocument();
  });

  it("shows an error instead of a figure when net worth could not be calculated", async () => {
    mockBaseline();
    server.use(
      http.get(`${API_URL}/reports/financial-overview`, () =>
        HttpResponse.json({ ...OVERVIEW, netWorth: { status: "error" } })
      )
    );
    renderWithProviders(<DashboardPage />, { withAuth: true });

    expect(await screen.findByText("Net worth could not be calculated.")).toBeInTheDocument();
  });

  it("charts the report figures, so expenses match the net expenses card", async () => {
    mockBaseline();
    server.use(
      http.get(`${API_URL}/reports/monthly-cashflow`, () =>
        HttpResponse.json({
          cashflow: [{ month: "2024-01", income: 9000000, expenses: 9000000, reportIncome: 1000, reportExpenses: 400 }],
          currency: "USD"
        })
      )
    );
    const { container } = renderWithProviders(<DashboardPage />, { withAuth: true });

    await waitFor(() => {
      const ticks = [...container.querySelectorAll(".recharts-yAxis .recharts-cartesian-axis-tick-value")].map(
        (tick) => tick.textContent ?? ""
      );
      expect(ticks.length).toBeGreaterThan(0);
      expect(ticks.some((tick) => /M$/.test(tick))).toBe(false);
    });
  });

  it("formats metrics in the currency the report was computed in, not the profile's", async () => {
    mockBaseline();
    server.use(
      http.get(`${API_URL}/reports/summary`, () =>
        HttpResponse.json({ summary: { totalIncome: 1000, totalNetExpenses: 400 }, currency: "MXN" })
      )
    );
    renderWithProviders(<DashboardPage />, { withAuth: true });

    await waitFor(() =>
      expect(screen.getByText("Total income").parentElement).toHaveTextContent("MX$1,000.00")
    );
  });

  it("renders recent transactions with income/expense styling", async () => {
    mockBaseline();
    renderWithProviders(<DashboardPage />, { withAuth: true });

    await waitFor(() => expect(screen.getByText("Paycheck")).toBeInTheDocument());
    expect(screen.getByText("Groceries")).toBeInTheDocument();
    expect(screen.getByText("$42.50")).toHaveClass("text-coral");
  });

  it("renders an empty recent-activity list gracefully", async () => {
    mockBaseline();
    server.use(
      http.get(`${API_URL}/reports/summary`, () =>
        HttpResponse.json({
          summary: {
            totalIncome: 0,
            totalGrossIncome: 0,
            totalNetIncome: 0,
            totalExpenses: 0,
            totalGrossExpenses: 0,
            totalExpenseReimbursements: 0,
            totalNetExpenses: 0,
            currentBalance: 0,
            reportIncome: 0,
            reportExpenses: 0,
            reportBalance: 0
          },
          currency: "USD"
        })
      ),
      http.get(`${API_URL}/reports/monthly-cashflow`, () =>
        HttpResponse.json({ cashflow: [], currency: "USD" })
      ),
      http.get(`${API_URL}/transactions`, () => HttpResponse.json({ data: [], meta: {} }))
    );

    renderWithProviders(<DashboardPage />, { withAuth: true });

    await waitFor(() => expect(screen.getByText("Recent activity")).toBeInTheDocument());
    expect(screen.queryByText("Paycheck")).not.toBeInTheDocument();
  });

  it("shows the partial-data notice when the cashflow is partial", async () => {
    mockBaseline();
    server.use(
      http.get(`${API_URL}/reports/monthly-cashflow`, () =>
        HttpResponse.json({ cashflow: [], currency: "USD", partial: true })
      )
    );

    renderWithProviders(<DashboardPage />, { withAuth: true });

    expect(await screen.findByText(/partial data/i)).toBeInTheDocument();
  });

  it("requests monthly cashflow bucketed by the device timeZone", async () => {
    const originalTz = process.env.TZ;
    process.env.TZ = "Pacific/Kiritimati";
    try {
      mockBaseline();
      let timeZone: string | null = null;
      server.use(
        http.get(`${API_URL}/reports/monthly-cashflow`, ({ request }) => {
          timeZone = new URL(request.url).searchParams.get("timeZone");
          return HttpResponse.json({ cashflow: [], currency: "USD" });
        })
      );
      renderWithProviders(<DashboardPage />, { withAuth: true });

      await waitFor(() => expect(timeZone).toBe("Pacific/Kiritimati"));
    } finally {
      process.env.TZ = originalTz;
    }
  });

  it("formats large cashflow axis ticks compactly so labels do not overflow", async () => {
    mockBaseline();
    server.use(
      http.get(`${API_URL}/reports/monthly-cashflow`, () =>
        HttpResponse.json({
          cashflow: [{ month: "2024-01", reportIncome: 1234567, reportExpenses: 400 }],
          currency: "USD"
        })
      )
    );
    const { container } = renderWithProviders(<DashboardPage />, { withAuth: true });

    await waitFor(() => {
      const ticks = [...container.querySelectorAll(".recharts-yAxis .recharts-cartesian-axis-tick-value")].map(
        (tick) => tick.textContent ?? ""
      );
      expect(ticks.length).toBeGreaterThan(0);
      expect(ticks.some((tick) => /M$/.test(tick))).toBe(true);
      expect(ticks.every((tick) => !tick.includes(","))).toBe(true);
    });
  });
});
