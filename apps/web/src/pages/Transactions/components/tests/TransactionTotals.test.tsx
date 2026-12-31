import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { TransactionTotals } from "../TransactionTotals";

const where = { field: "type", op: "=", value: "expense" };

function renderTotals(body: object) {
  const asked: (string | null)[] = [];
  server.use(
    http.get("http://localhost:4000/transactions/summary", ({ request }) => {
      asked.push(new URL(request.url).searchParams.get("query"));
      return HttpResponse.json(body);
    })
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TransactionTotals where={where} />
    </QueryClientProvider>
  );
  return asked;
}

describe("TransactionTotals", () => {
  it("asks for the list's filters and keeps each currency, and income and expenses, apart", async () => {
    const asked = renderTotals({
      currency: "MXN",
      income: 100,
      expenses: 286.75,
      balance: -186.75,
      byCurrency: [
        { currency: "MXN", income: 100, expenses: 0 },
        { currency: "USD", income: 0, expenses: 15.5 }
      ],
      estimated: true,
      partial: true,
      excluded: ["GBP"]
    });

    const totals = await screen.findByRole("region", { name: "Totals of all matching transactions" });

    expect(asked).toEqual([JSON.stringify({ where })]);
    expect(totals).toHaveTextContent(/USD.*Income.*0\.00.*Expenses.*15\.50/);
    expect(totals).toHaveTextContent(/estimated at current rates\) \(partial\): income.*100\.00, expenses.*286\.75/);
    expect(totals).toHaveTextContent("Price unavailable: GBP");
  });

  it("shows no converted total when everything is already in the preferred currency", async () => {
    renderTotals({ currency: "MXN", income: 0, expenses: 5, balance: -5, byCurrency: [{ currency: "MXN", income: 0, expenses: 5 }], estimated: false });

    expect(await screen.findByRole("region")).not.toHaveTextContent("In MXN");
  });
});
