import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { Route, Routes, useNavigate } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AuthProvider } from "../../hooks/useAuth";
import { AppLayout } from "../../layout/AppLayout";
import { AccountDetailPage } from "../../pages/Accounts/AccountDetailPage";
import { TransactionDetailPage } from "../../pages/Transactions/TransactionDetailPage";
import { server } from "../mocks/server";
import { TestRouter } from "../utils/TestRouter";

const API_URL = "http://localhost:4000";

const user = {
  id: "user-1",
  name: "Jane",
  email: "jane@example.com",
  planType: "free",
  mobileSidebarSide: "left",
  createdAt: "",
  updatedAt: ""
};

const transaction = (id: string, name: string) => ({
  id,
  name,
  amount: "10",
  executionCurrency: "USD",
  exchangeRate: 1,
  amountInPreferredCurrency: 10,
  type: "expense",
  date: "2026-05-31T21:33:15.979Z",
  accountId: "a",
  categoryId: "cat-1",
  account: { id: "a", name: "Checking" },
  category: { id: "cat-1", name: "Food" },
  createdAt: "",
  updatedAt: ""
});

const account = (id: string, name: string) => ({
  id,
  name,
  type: "checking",
  identifier: "1234",
  currency: "USD",
  initialBalance: "0",
  currentBalance: "0",
  isArchived: false,
  source: "manual",
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z"
});

function mockApi() {
  const json = (path: string, body: Record<string, unknown>) =>
    http.get(`${API_URL}${path}`, () => HttpResponse.json(body));
  server.use(
    http.post(`${API_URL}/auth/refresh`, () => HttpResponse.json({ token: "tok", user })),
    json("/notifications/unread-count", { count: 0 }),
    json("/transactions/imported/pending-count", { count: 0 }),
    json("/transactions/a", { transaction: transaction("a", "Groceries") }),
    json("/transactions/b", { transaction: transaction("b", "Rent") }),
    json("/accounts", { accounts: [account("a", "Checking"), account("b", "Savings")] }),
    json("/categories", { categories: [] }),
    json("/groups", { groups: [] }),
    json("/currencies", { currencies: [], fiat: [], crypto: [] }),
    json("/providers/connectors", { connectors: [] }),
    json("/providers/accounts", { accounts: [] }),
    http.put(`${API_URL}/users/me/default-time-zone`, () => HttpResponse.json({ user }))
  );
}

function History({ base }: { base: string }) {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => navigate(`${base}/a`)}>Open A</button>
      <button type="button" onClick={() => navigate(-1)}>History back</button>
    </>
  );
}

function renderAt(base: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  });
  render(
    <QueryClientProvider client={queryClient}>
      <TestRouter initialEntries={[`${base}/b`]}>
        <AuthProvider>
          <History base={base} />
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/transactions/:id" element={<TransactionDetailPage />} />
              <Route path="/accounts/:id" element={<AccountDetailPage />} />
            </Route>
          </Routes>
        </AuthProvider>
      </TestRouter>
    </QueryClientProvider>
  );
}

describe("unsaved edits stay with their record", () => {
  it.each([
    ["/transactions", "Rent", "Groceries"],
    ["/accounts", "Savings", "Checking"]
  ])("going back under %s does not carry an edit to the previous record", async (base, nameB, nameA) => {
    mockApi();
    renderAt(base);
    const actor = userEvent.setup();

    expect(await screen.findByLabelText("Name")).toHaveValue(nameB);
    await actor.click(screen.getByRole("button", { name: "Open A" }));
    expect(await screen.findByDisplayValue(nameA)).toBeInTheDocument();
    await actor.type(screen.getByLabelText("Name"), " edited");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();

    await actor.click(screen.getByRole("button", { name: "History back" }));
    await actor.click(screen.getByRole("button", { name: "Discard changes" }));

    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveValue(nameB));
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  });
});
