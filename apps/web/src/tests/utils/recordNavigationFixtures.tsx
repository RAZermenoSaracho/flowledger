import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, delay, http } from "msw";
import { Route, Routes, useNavigate } from "react-router-dom";
import { AuthProvider } from "../../hooks/useAuth";
import { AppLayout } from "../../layout/AppLayout";
import { ProtectedRoute } from "../../layout/ProtectedRoute";
import { AccountDetailPage } from "../../pages/Accounts/AccountDetailPage";
import { AccountsPage } from "../../pages/Accounts/AccountsPage";
import { DebtsPage } from "../../pages/Debts/DebtsPage";
import { PersonDebtDetailPage } from "../../pages/Debts/PersonDebtDetailPage";
import { GroupDetailPage } from "../../pages/Groups/GroupDetailPage";
import { GroupsPage } from "../../pages/Groups/GroupsPage";
import { NotificationModelDetailPage } from "../../pages/NotificationModels/NotificationModelDetailPage";
import { NotificationModelsPage } from "../../pages/NotificationModels/NotificationModelsPage";
import { SharedExpenseDetailPage } from "../../pages/SharedExpenses/SharedExpenseDetailPage";
import { TransactionDetailPage } from "../../pages/Transactions/TransactionDetailPage";
import { TransactionsPage } from "../../pages/Transactions/TransactionsPage";
import { matchesWhere, type WhereNode } from "../../utils/searchDomain";
import { makeNotificationModel } from "../mocks/handlers";
import { server } from "../mocks/server";
import { TestRouter } from "./TestRouter";

export const API_URL = "http://localhost:4000";

const user = {
  id: "user-1",
  name: "Jane",
  email: "jane@example.com",
  planType: "free",
  mobileSidebarSide: "left",
  createdAt: "",
  updatedAt: ""
};

/** An expense row as the transactions API returns it. */
export const transaction = (id: string, name: string, category = "Food") => ({
  id,
  name,
  amount: "10",
  executionCurrency: "USD",
  exchangeRate: 1,
  amountInPreferredCurrency: 10,
  type: "expense",
  date: "2026-05-31T21:33:15.979Z",
  accountId: "acc-a",
  categoryId: category.toLowerCase(),
  account: { id: "acc-a", name: "Checking" },
  category: { id: category.toLowerCase(), name: category },
  createdAt: "",
  updatedAt: ""
});

/** A checking account row as the accounts API returns it. */
export const account = (id: string, name: string) => ({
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

const group = (id: string, name: string) => ({
  id,
  name,
  isArchived: false,
  members: [{ userId: "user-1", role: "admin", user }],
  categories: [],
  createdAt: "",
  updatedAt: ""
});

const sharedExpense = (id: string, title: string) => ({
  id,
  title,
  ownerUserId: "user-1",
  totalAmount: "100",
  currency: "USD",
  status: "open",
  participants: [],
  owner: { id: "user-1", username: "jane", nickname: null, displayName: "Jane" },
  createdAt: "",
  updatedAt: ""
});

const balance = (key: string, name: string) => ({
  key,
  person: { id: key, username: key, nickname: null, displayName: name },
  fallbackName: name,
  theyOweMe: [],
  iOweThem: [],
  theyOweMeTotal: 0,
  iOweThemTotal: 0,
  netBalance: 0
});

export const names = ["Alpha", "Bravo", "Charlie", "Delta", "Echo"];

/** The record id used for a display name. */
export const slug = (name: string) => name.toLowerCase();

export let transactions = names.map((name) => transaction(slug(name), name));

export let listQueries: { where?: WhereNode; sort?: unknown; pagination?: { offset: number; limit: number } }[] = [];

function mockApi() {
  const json = (path: string, body: () => Record<string, unknown>) =>
    http.get(`${API_URL}${path}`, () => HttpResponse.json(body()));
  const byId = <T extends { id: string }>(path: string, key: string, rows: () => T[]) =>
    http.get(`${API_URL}${path}/:id`, ({ params }) => {
      const row = rows().find((item) => item.id === params.id);
      return row ? HttpResponse.json({ [key]: row }) : HttpResponse.json({ error: "Not found" }, { status: 404 });
    });
  server.use(
    http.post(`${API_URL}/auth/refresh`, () => HttpResponse.json({ token: "tok", user })),
    json("/notifications/unread-count", () => ({ count: 0 })),
    json("/transactions/imported/pending-count", () => ({ count: 0 })),
    json("/transactions/imported", () => ({ data: [], meta: { total: 0 } })),
    http.get(`${API_URL}/transactions`, ({ request }) => {
      const query = JSON.parse(new URL(request.url).searchParams.get("query") ?? "{}") as (typeof listQueries)[number];
      listQueries.push(query);
      const matching = transactions.filter((row) => matchesWhere(row, query.where));
      const { offset = 0, limit = 50 } = query.pagination ?? {};
      return HttpResponse.json({
        data: matching.slice(offset, offset + limit),
        meta: { total: matching.length, hasNext: offset + limit < matching.length }
      });
    }),
    byId("/transactions", "transaction", () => transactions),
    json("/accounts", () => ({ accounts: [account("acc-a", "Checking"), account("acc-b", "Savings")] })),
    json("/categories", () => ({ categories: [] })),
    json("/groups", () => ({ groups: [group("g-1", "Home"), group("g-2", "Trip")] })),
    byId("/groups", "group", () => [group("g-1", "Home"), group("g-2", "Trip")]),
    json("/shared-expenses", () => ({ sharedExpenses: [sharedExpense("se-1", "Dinner"), sharedExpense("se-2", "Taxi")] })),
    byId("/shared-expenses", "sharedExpense", () => [sharedExpense("se-1", "Dinner"), sharedExpense("se-2", "Taxi")]),
    json("/debts", () => ({
      iOwe: [],
      owedToMe: [],
      balances: [balance("user-2", "Sam"), balance("user-3", "Lee")],
      pendingSettlementRequests: [],
      approvedSettlementRequests: [],
      settledDebts: [],
      reversalRequests: []
    })),
    json("/notification-models", () => ({
      data: [makeNotificationModel({ id: "nm-1", name: "Plata" }), makeNotificationModel({ id: "nm-2", name: "Nu" })],
      meta: { total: 2, hasNext: false }
    })),
    byId("/notification-models", "model", () => [
      makeNotificationModel({ id: "nm-1", name: "Plata" }),
      makeNotificationModel({ id: "nm-2", name: "Nu" })
    ]),
    json("/currencies", () => ({ currencies: [], fiat: [], crypto: [] })),
    json("/providers/connectors", () => ({ connectors: [] })),
    json("/providers/accounts", () => ({ accounts: [] })),
    http.put(`${API_URL}/users/me/default-time-zone`, () => HttpResponse.json({ user }))
  );
}

function HistoryBack() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)}>
      History back
    </button>
  );
}

/** Renders the app routes at `entry` and returns the user-event actor. */
export function renderAt(entry: string | { pathname: string; state: unknown }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  });
  render(
    <QueryClientProvider client={queryClient}>
      <TestRouter initialEntries={[entry]}>
        <AuthProvider>
          <HistoryBack />
          <Routes>
            <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
              <Route path="/transactions" element={<TransactionsPage />} />
              <Route path="/transactions/:id" element={<TransactionDetailPage />} />
              <Route path="/accounts" element={<AccountsPage />} />
              <Route path="/accounts/:id" element={<AccountDetailPage />} />
              <Route path="/groups" element={<GroupsPage />} />
              <Route path="/groups/:id" element={<GroupDetailPage />} />
              <Route path="/debts" element={<DebtsPage />} />
              <Route path="/debts/balances/:personKey" element={<PersonDebtDetailPage />} />
              <Route path="/debts/shared-expenses/:id" element={<SharedExpenseDetailPage />} />
              <Route path="/notification-models" element={<NotificationModelsPage />} />
              <Route path="/notification-models/:id" element={<NotificationModelDetailPage />} />
            </Route>
          </Routes>
        </AuthProvider>
      </TestRouter>
    </QueryClientProvider>
  );
  return userEvent.setup();
}

/** The pager's Next record button. */
export const next = () => screen.getByRole("button", { name: "Next record" });

/** The pager's Previous record button. */
export const previous = () => screen.getByRole("button", { name: "Previous record" });

/** Waits for the page heading of the open record. */
export const heading = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });

/** Opens a record from its list link once the list has settled. */
export const open = async (actor: ReturnType<typeof userEvent.setup>, name: RegExp) => {
  await screen.findByRole("link", { name });
  // The list is fetched again once its SearchBar reports, replacing the first rows.
  await delay(100);
  await actor.click(await screen.findByRole("link", { name }));
};

/** Two records per window, so the third record sits past a page edge. */
export const smallPages = () => window.localStorage.setItem("flowledger:list-limit:transactions", "2");

/** Replaces the rows the mocked transactions API serves. */
export function setTransactions(replacement: typeof transactions) {
  transactions = replacement;
}

/** Restores the five-record list, clears stored preferences and installs the mocked API. Run before each test. */
export function resetRecordNavigation() {
  window.localStorage.clear();
  transactions = names.map((name) => transaction(slug(name), name));
  listQueries = [];
  mockApi();
}
