import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, delay, http } from "msw";
import { Route, Routes, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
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

const transaction = (id: string, name: string, category = "Food") => ({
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

const names = ["Alpha", "Bravo", "Charlie", "Delta", "Echo"];
const slug = (name: string) => name.toLowerCase();

let transactions = names.map((name) => transaction(slug(name), name));
let listQueries: { where?: WhereNode; sort?: unknown; pagination?: { offset: number; limit: number } }[] = [];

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

function renderAt(entry: string | { pathname: string; state: unknown }) {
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

const next = () => screen.getByRole("button", { name: "Next record" });
const previous = () => screen.getByRole("button", { name: "Previous record" });
const heading = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });
const open = async (actor: ReturnType<typeof userEvent.setup>, name: RegExp) => {
  await screen.findByRole("link", { name });
  // The list is fetched again once its SearchBar reports, replacing the first rows.
  await delay(100);
  await actor.click(await screen.findByRole("link", { name }));
};

/** Holds the next list request, answering with the third record once released. */
function holdNextWindow() {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  server.use(
    http.get(`${API_URL}/transactions`, async () => {
      await released;
      return HttpResponse.json({ data: [transactions[2]], meta: { total: 5 } });
    }, { once: true })
  );
  return () => release();
}

/** Two records per window, so the third record sits past a page edge. */
const smallPages = () => window.localStorage.setItem("flowledger:list-limit:transactions", "2");

beforeEach(() => {
  window.localStorage.clear();
  transactions = names.map((name) => transaction(slug(name), name));
  listQueries = [];
  mockApi();
});

describe("previous and next on a transaction", () => {
  it("follows the filtered list, keeps focus on the used button and wraps at the ends", async () => {
    transactions = [
      transaction("alpha", "Cafe one"),
      transaction("x", "Rent"),
      transaction("bravo", "Cafe two"),
      transaction("charlie", "Cafe three")
    ];
    const actor = renderAt("/transactions");
    await screen.findByRole("link", { name: /Rent/ });
    await actor.type(screen.getByRole("searchbox", { name: "Search transactions" }), "Cafe{Enter}");
    await waitFor(() => expect(screen.queryByRole("link", { name: /Rent/ })).not.toBeInTheDocument());
    await open(actor, /Cafe two/);

    expect(await screen.findByText("2 of 3")).toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Cafe three")).toBeInTheDocument();
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    expect(next()).toHaveFocus();

    await actor.click(next());
    expect(await heading("Cafe one")).toBeInTheDocument();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    await actor.click(previous());
    expect(await heading("Cafe three")).toBeInTheDocument();
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Rent/ })).not.toBeInTheDocument();
  });

  it("returns focus to the button that was used", async () => {
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await actor.click(await screen.findByRole("button", { name: "Next record" }));
    expect(await heading("Charlie")).toBeInTheDocument();
    expect(next()).toHaveFocus();
  });

  it("crosses page edges in both directions with the list's filters and sorting", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    expect(await screen.findByText("2 of 5")).toBeInTheDocument();
    const listSort = listQueries.at(-1)!.sort;

    await actor.click(next());
    expect(await heading("Charlie")).toBeInTheDocument();
    expect(screen.getByText("3 of 5")).toBeInTheDocument();
    expect(listQueries.at(-1)!.sort).toEqual(listSort);
    expect(listQueries.at(-1)!.pagination!.limit).toBeLessThanOrEqual(12);

    await actor.click(previous());
    expect(await heading("Bravo")).toBeInTheDocument();
    expect(screen.getByText("2 of 5")).toBeInTheDocument();
  });

  it("does not skip a record when the current one has left the filter", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    transactions = transactions.filter((row) => row.id !== "alpha");

    await actor.click(next());
    expect(await heading("Charlie")).toBeInTheDocument();
    expect(screen.getByText("2 of 4")).toBeInTheDocument();
  });

  it("wraps to the first record when the list has shrunk since it was opened", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    transactions = transactions.slice(0, 2);

    await actor.click(next());
    expect(await heading("Alpha")).toBeInTheDocument();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
  });

  it("disables both once only the open record is left", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    transactions = [transactions[1]!];

    await actor.click(next());
    expect(await screen.findByText("1 of 1")).toBeInTheDocument();
    expect(screen.getByText("Only one record in this list.")).toHaveAttribute("aria-live", "polite");
    expect(next()).toBeDisabled();
    expect(previous()).toBeDisabled();
    expect(screen.getByRole("heading", { level: 1, name: "Bravo" })).toBeInTheDocument();
  });

  it("wraps across the pages of a filtered and sorted list and continues from there", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await screen.findByText("1 of 5");
    const listSort = listQueries.at(-1)!.sort;
    const before = listQueries.length;

    await actor.click(previous());
    expect(await heading("Echo")).toBeInTheDocument();
    expect(screen.getByText("5 of 5")).toBeInTheDocument();
    expect(listQueries.slice(before)).toEqual([expect.objectContaining({ sort: listSort, pagination: { kind: "range", offset: 4, limit: 2 } })]);

    await actor.click(previous());
    expect(await heading("Delta")).toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Echo")).toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Alpha")).toBeInTheDocument();
    expect(screen.getByText("1 of 5")).toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Bravo")).toBeInTheDocument();
  });

  it("finds the real last record when records were added or deleted since the list was opened", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await screen.findByText("1 of 5");
    transactions = [...transactions, transaction("foxtrot", "Foxtrot"), transaction("golf", "Golf")];

    await actor.click(previous());
    expect(await heading("Golf")).toBeInTheDocument();
    expect(screen.getByText("7 of 7")).toBeInTheDocument();

    await actor.click(next());
    await screen.findByText("1 of 7");
    transactions = transactions.slice(0, 3);
    await actor.click(previous());
    expect(await heading("Charlie")).toBeInTheDocument();
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
  });

  it.each([
    ["the fetch fails", () => HttpResponse.json({ error: "boom" }, { status: 500 })],
    ["the fetch comes back empty", () => HttpResponse.json({ data: [], meta: { total: 0 } })]
  ])("stays, keeping the draft, when %s at the wrap", async (_case, response) => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await screen.findByText("1 of 5");
    await actor.type(await screen.findByLabelText("Name"), " edited");
    server.use(http.get(`${API_URL}/transactions`, response));

    await actor.click(previous());
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the previous record.");
    expect(screen.getByLabelText("Name")).toHaveValue("Alpha edited");
    expect(screen.getByText("1 of 5")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Discard changes" })).not.toBeInTheDocument();
  });

  it("asks before wrapping over unsaved edits", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await actor.type(await screen.findByLabelText("Name"), " edited");

    await actor.click(previous());
    await actor.click(await screen.findByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Alpha edited");

    await actor.click(previous());
    await actor.click(await screen.findByRole("button", { name: "Discard changes" }));
    expect(await screen.findByDisplayValue("Echo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  });

  it("returns to the list in one browser Back after wrapping", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await actor.click(await screen.findByRole("button", { name: "Previous record" }));
    await heading("Echo");

    await actor.click(screen.getByRole("button", { name: "History back" }));
    expect(await screen.findByRole("link", { name: /Alpha/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Transactions" })).toBeInTheDocument();
  });

  it("follows the displayed order of a grouped list", async () => {
    transactions = [transaction("alpha", "Alpha", "Rent"), transaction("bravo", "Bravo", "Food"), transaction("charlie", "Charlie", "Rent")];
    const actor = renderAt("/transactions");
    await screen.findByRole("link", { name: /Alpha/ });
    await actor.click(screen.getByRole("button", { name: "Filter, group, and sort" }));
    await actor.click(screen.getByRole("checkbox", { name: "Category" }));
    await open(actor, /Bravo/);

    expect(await screen.findByText("1 of 3")).toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Alpha")).toBeInTheDocument();
  });

  it("shows no controls on a record opened by address", async () => {
    renderAt("/transactions/bravo");
    expect(await heading("Bravo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next record" })).not.toBeInTheDocument();
  });

  it("keeps the controls on reload, when history still holds the list", async () => {
    renderAt({ pathname: "/transactions/bravo", state: { owner: "user-1", from: "/transactions", pager: { ids: ["alpha", "bravo"], offset: 0, total: 2 } } });
    expect(await screen.findByText("2 of 2")).toBeInTheDocument();
  });

  it("shows not found, with the controls, for a neighbour that is gone", async () => {
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await screen.findByText("1 of 5");
    transactions = transactions.filter((row) => row.id !== "bravo");

    await actor.click(next());
    expect(await screen.findByRole("heading", { name: "Transaction not found" })).toBeInTheDocument();
    expect(screen.queryByText("Bravo")).not.toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Charlie")).toBeInTheDocument();
  });

  it("asks before leaving unsaved edits and never carries them over", async () => {
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await actor.type(await screen.findByLabelText("Name"), " edited");

    await actor.click(next());
    await actor.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Alpha edited");

    await actor.click(next());
    await actor.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(await screen.findByDisplayValue("Bravo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    await actor.click(previous());
    expect(await screen.findByDisplayValue("Alpha")).toBeInTheDocument();
  });

  it("keeps the controls across tab switches", async () => {
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await actor.click(await screen.findByRole("tab", { name: "Sharing" }));
    expect(screen.getByText("1 of 5")).toBeInTheDocument();
  });

  it("alerts when the next window cannot be fetched and allows a retry", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    server.use(http.get(`${API_URL}/transactions`, () => HttpResponse.json({ error: "boom" }, { status: 500 }), { once: true }));

    await actor.click(next());
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the next record.");
    await actor.click(next());
    expect(await heading("Charlie")).toBeInTheDocument();
  });

  it("takes one step on rapid clicks", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    // Held, so the response cannot arrive between the two clicks and make the second one a new step.
    const release = holdNextWindow();
    const before = listQueries.length;

    await actor.dblClick(next());
    release();
    expect(await heading("Charlie")).toBeInTheDocument();
    // The held handler records nothing, so any query here is a second fetch.
    expect(listQueries.length).toBe(before);
  });

  it("confirms at the moment of moving when the user edited while the window loaded", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    const release = holdNextWindow();

    await actor.click(next());
    await actor.type(screen.getByLabelText("Name"), " edited");
    release();

    await actor.click(await screen.findByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Bravo edited");
  });

  it("does not move a user who left while the window was loading", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    const release = holdNextWindow();

    await actor.click(next());
    await actor.click(screen.getByRole("link", { name: "Back" }));
    release();
    await delay(120);
    expect(screen.queryByRole("heading", { level: 1, name: "Charlie" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Transactions" })).toBeInTheDocument();
  });
});

describe("returning to the list", () => {
  it("restores search and page window from the back arrow after paging", async () => {
    smallPages();
    transactions = [...names.map((name) => transaction(slug(name), `Cafe ${name}`)), transaction("x", "Rent")];
    const actor = renderAt("/transactions");
    await screen.findByRole("link", { name: /Cafe Alpha/ });
    await actor.type(screen.getByRole("searchbox", { name: "Search transactions" }), "Cafe{Enter}");
    await open(actor, /Cafe Bravo/);
    await actor.click(await screen.findByRole("button", { name: "Next record" }));
    await heading("Cafe Charlie");

    await actor.click(screen.getByRole("link", { name: "Back" }));

    expect(await screen.findByRole("link", { name: /Cafe Charlie/ })).toBeInTheDocument();
    expect(screen.getByText("Name contains Cafe")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Cafe Alpha/ })).not.toBeInTheDocument();
    expect(listQueries.at(-1)!.pagination!.offset).toBe(2);
  });

  it("keeps a restored page window while the filter's options are still loading", async () => {
    smallPages();
    const domain = {
      type: "group",
      id: "root",
      connector: "and",
      children: [{ type: "condition", id: "c", fieldName: "accountId", operator: "=", value: "acc-a" }]
    };
    const query = {
      domain,
      where: { field: "accountId", op: "=", value: "acc-a" },
      sort: [{ field: "date", direction: "desc" }]
    };
    server.use(http.get(`${API_URL}/accounts`, async () => {
      await delay(50);
      return HttpResponse.json({ accounts: [account("acc-a", "Checking")] });
    }));
    renderAt({ pathname: "/transactions", state: { owner: "user-1", views: { transactions: { query, offset: 2 } } } });

    expect(await screen.findByRole("link", { name: /Charlie/ })).toBeInTheDocument();
    await delay(120);
    expect(screen.queryByRole("link", { name: /Alpha/ })).not.toBeInTheDocument();
    expect(listQueries.at(-1)!.pagination!.offset).toBe(2);
  });

  it("returns to the restored list after deleting the open record", async () => {
    smallPages();
    server.use(
      http.delete(`${API_URL}/transactions/:id`, ({ params }) => {
        transactions = transactions.filter((row) => row.id !== params.id);
        return new HttpResponse(null, { status: 204 });
      })
    );
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await actor.click(await screen.findByRole("button", { name: "Next record" }));
    await heading("Charlie");

    await actor.click(screen.getByRole("button", { name: "Record actions" }));
    await actor.click(screen.getByRole("menuitem", { name: "Delete" }));
    await actor.click(screen.getByRole("button", { name: "Delete transaction" }));

    expect(await screen.findByRole("link", { name: /Delta/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Alpha/ })).not.toBeInTheDocument();
  });

  it("restores search and grouping on browser Back", async () => {
    transactions = [transaction("alpha", "Cafe one"), transaction("x", "Rent")];
    const actor = renderAt("/transactions");
    await screen.findByRole("link", { name: /Rent/ });
    await actor.type(screen.getByRole("searchbox", { name: "Search transactions" }), "Cafe{Enter}");
    await actor.click(screen.getByRole("button", { name: "Filter, group, and sort" }));
    await actor.click(screen.getByRole("checkbox", { name: "Category" }));
    await open(actor, /Cafe one/);
    await heading("Cafe one");

    await actor.click(screen.getByRole("button", { name: "History back" }));

    expect(await screen.findByText("Name contains Cafe")).toBeInTheDocument();
    expect(screen.getByText("Group by Category")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Rent/ })).not.toBeInTheDocument();
  });
});

describe("the other record types", () => {
  it.each([
    ["accounts", "/accounts", /^Checking/, "Checking", "Savings", "Back to accounts"],
    ["groups", "/groups", /Home/, "Home", "Trip", "Back to groups"],
    ["shared expenses", "/debts?tab=sharedExpenses", /Dinner/, "Dinner", "Taxi", "Back to shared expenses"],
    ["balances", "/debts?tab=balances", /Sam/, "Sam", "Lee", "Back to balances"],
    ["notification models", "/notification-models", /Plata/, "Plata", "Nu", "Back to notification models"]
  ])("steps through %s and returns to the list", async (_label, list, link, first, second, back) => {
    const actor = renderAt(list);
    await open(actor, link);
    expect(await screen.findByText("1 of 2")).toBeInTheDocument();

    await actor.click(next());
    expect(await heading(new RegExp(`^${second}`))).toBeInTheDocument();
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
    await actor.click(previous());
    expect(await heading(new RegExp(`^${first}`))).toBeInTheDocument();

    await actor.click(screen.getByRole("link", { name: back }));
    expect(await screen.findByRole("link", { name: link })).toBeInTheDocument();
  });

  it("steps through an account's Transactions tab and returns to that account with its own controls", async () => {
    const actor = renderAt("/accounts");
    await open(actor, /^Checking/);
    await actor.click(await screen.findByRole("tab", { name: "Transactions" }));
    await actor.click((await screen.findAllByRole("link", { name: "Bravo" }))[0]!);
    expect(await screen.findByText("2 of 5")).toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Charlie")).toBeInTheDocument();

    await actor.click(screen.getByRole("link", { name: "Back" }));

    expect(await heading("Checking")).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Record navigation" })).getByText("1 of 2")).toBeInTheDocument();
  });
});

describe("record actions on a record reached through the pager", () => {
  /** Opens Checking from the list, steps to Savings and opens its actions menu. */
  async function menuOfNext(actor: ReturnType<typeof userEvent.setup>, list: string, link: RegExp, second: string) {
    await open(actor, link);
    await screen.findByText("1 of 2");
    await actor.click(next());
    await heading(second);
    await actor.click(screen.getByRole("button", { name: "Record actions" }));
  }

  it.each([
    ["account", "/accounts", /^Checking/, "Savings", "acc-b", "accounts"],
    ["group", "/groups", /Home/, "Trip", "g-2", "groups"]
  ])("returns to the list after deleting that %s", async (kind, list, link, second, id, path) => {
    server.use(http.delete(`${API_URL}/${path}/${id}`, () => new HttpResponse(null, { status: 204 })));
    const actor = renderAt(list);
    await menuOfNext(actor, list, link, second);
    await actor.click(screen.getByRole("menuitem", { name: "Delete" }));
    await actor.type(within(screen.getByRole("dialog", { name: `Delete ${kind}?` })).getByRole("textbox"), second);
    await actor.click(screen.getByRole("button", { name: `Delete ${kind}` }));

    expect(await screen.findByRole("link", { name: link })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Record navigation" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: `Delete ${kind}?` })).not.toBeInTheDocument();

    await actor.click(screen.getByRole("button", { name: "History back" }));
    await delay(50);
    expect(screen.queryByRole("heading", { level: 1, name: second })).not.toBeInTheDocument();
  });
});

type Actor = ReturnType<typeof userEvent.setup>;

/** Holds the mutation at `method path` until the returned release is called, then lets it succeed. */
function holdMutation(method: "post" | "delete", path: string) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  server.use(
    http[method](`${API_URL}${path}`, async () => {
      await released;
      return method === "delete" ? new HttpResponse(null, { status: 204 }) : HttpResponse.json({});
    })
  );
  return () => release();
}

const menu = async (actor: Actor, item: string) => {
  await actor.click(screen.getByRole("button", { name: "Record actions" }));
  await actor.click(screen.getByRole("menuitem", { name: item }));
};

const typedDelete = (kind: string, name: string) => async (actor: Actor) => {
  await menu(actor, "Delete");
  await actor.type(within(screen.getByRole("dialog", { name: `Delete ${kind}?` })).getByRole("textbox"), name);
  await actor.click(screen.getByRole("button", { name: `Delete ${kind}` }));
};

const lateActions = [
  {
    label: "a group delete", list: "/groups", link: /Home/, second: "Trip", method: "delete", path: "/groups/g-1",
    refetched: "/groups/g-2", away: "Accounts", act: typedDelete("group", "Home")
  },
  {
    label: "a group archive", list: "/groups", link: /Home/, second: "Trip", method: "post", path: "/groups/g-1/archive",
    refetched: "/groups/g-2", away: "Accounts", act: (actor: Actor) => menu(actor, "Archive")
  },
  {
    label: "a group archive instead of delete", list: "/groups", link: /Home/, second: "Trip", method: "post",
    path: "/groups/g-1/archive", refetched: "/groups/g-2", away: "Accounts",
    act: async (actor: Actor) => {
      await menu(actor, "Delete");
      await actor.click(screen.getByRole("button", { name: "Archive instead" }));
    }
  },
  {
    label: "leaving a group", list: "/groups", link: /Home/, second: "Trip", method: "delete",
    path: "/groups/g-1/members/user-1", refetched: "/groups/g-2", away: "Accounts",
    act: async (actor: Actor) => {
      await menu(actor, "Leave group");
      await actor.click(screen.getByRole("button", { name: "Leave group" }));
    }
  },
  {
    label: "an account delete", list: "/accounts", link: /^Checking/, second: "Savings", method: "delete",
    path: "/accounts/acc-a", refetched: "/accounts", away: "Groups", act: typedDelete("account", "Checking")
  },
  {
    label: "a transaction delete", list: "/transactions", link: /Alpha/, second: "Bravo", method: "delete",
    path: "/transactions/alpha", refetched: "/accounts", away: "Accounts",
    act: async (actor: Actor) => {
      await menu(actor, "Delete");
      await actor.click(screen.getByRole("button", { name: "Delete transaction" }));
    }
  },
  {
    label: "a notification model delete", list: "/notification-models", link: /Plata/, second: "Nu", method: "delete",
    path: "/notification-models/nm-1", refetched: "/notification-models/nm-2", away: "Accounts",
    act: async (actor: Actor) => {
      vi.spyOn(window, "confirm").mockReturnValue(true);
      await menu(actor, "Delete");
    }
  },
  {
    label: "a shared expense delete", list: "/debts?tab=sharedExpenses", link: /Dinner/, second: "Taxi",
    method: "delete", path: "/shared-expenses/se-1", refetched: "", away: "Accounts",
    act: async (actor: Actor) => {
      await menu(actor, "Delete shared expense");
      const dialog = screen.getByRole("dialog", { name: "Delete shared expense?" });
      await actor.type(within(dialog).getByRole("textbox"), "Dinner");
      await actor.click(within(dialog).getByRole("button", { name: "Delete shared expense" }));
    }
  }
] as const;

describe("an action that finishes after its record was left", () => {
  /** Opens the first record of the list and starts its action, without letting the server answer. */
  async function start(action: (typeof lateActions)[number]) {
    const release = holdMutation(action.method, action.path);
    const actor = renderAt(action.list);
    await open(actor, action.link);
    await screen.findByText(/^1 of /);
    await delay(100);
    await action.act(actor);
    return { actor, release };
  }

  const gets: string[] = [];
  const record = ({ request }: { request: Request }) => {
    if (request.method === "GET") gets.push(new URL(request.url).pathname);
  };
  beforeEach(() => {
    gets.length = 0;
    server.events.on("request:start", record);
    return () => server.events.removeListener("request:start", record);
  });

  it.each(lateActions)("stays on the next record and keeps its edit after $label", async (action) => {
    const { actor, release } = await start(action);
    await actor.click(next());
    await heading(new RegExp(`^${action.second}`));
    const field = await screen.findByLabelText(/^(Name|Title)$/);
    await actor.type(field, " edited");
    gets.length = 0;

    release();
    await delay(200);

    expect(screen.getByLabelText(/^(Name|Title)$/)).toHaveValue(`${action.second} edited`);
    expect(screen.getByText(/^2 of /)).toBeInTheDocument();
    if (action.refetched) expect(gets).toContain(action.refetched);
  });

  it.each(lateActions)("does not move a user who used a menu link during $label", async (action) => {
    const { actor, release } = await start(action);
    await actor.click(screen.getAllByRole("link", { name: action.away })[0]!);
    await heading(action.away).catch(() => screen.findByRole("heading", { name: action.away }));

    release();
    await delay(200);

    expect(screen.getByRole("heading", { name: action.away })).toBeInTheDocument();
  });

  it.each(lateActions)("does not move a user who went Back during $label", async (action) => {
    const { actor, release } = await start(action);
    await actor.click(screen.getByRole("button", { name: "History back" }));
    await screen.findByRole("link", { name: action.link });
    await actor.click(screen.getAllByRole("link", { name: action.away })[0]!);

    release();
    await delay(200);

    expect(screen.getByRole("heading", { name: action.away })).toBeInTheDocument();
  });
});

const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => transaction(`r${i + 1}`, `Row ${String(i + 1).padStart(2, "0")}`));
const row = (n: number) => `Row ${String(n).padStart(2, "0")}`;

/** Opens the transaction list on the window of `limit` rows starting after `offset`. */
function renderListAt(offset: number, limit: number, owner = "user-1") {
  window.localStorage.setItem("flowledger:list-limit:transactions", String(limit));
  const query = {
    domain: { type: "group", id: "root", connector: "and", children: [] },
    sort: [{ field: "date", direction: "desc" }]
  };
  return renderAt({ pathname: "/transactions", state: { owner, views: { transactions: { query, offset } } } });
}

const openRow = (actor: ReturnType<typeof userEvent.setup>, n: number) => open(actor, new RegExp(row(n)));
const notice = () => screen.queryByText(/some records may have been passed over/);

describe("page edges with small windows", () => {
  it.each([
    [10, 5, 15, "Next record", 16],
    [10, 5, 11, "Previous record", 10],
    [2, 2, 4, "Next record", 5],
    [2, 2, 3, "Previous record", 2]
  ])("from offset %i with %i rows, row %i steps to the adjacent one (%s)", async (offset, limit, from, button, to) => {
    transactions = rows(30);
    const actor = renderListAt(offset, limit);
    await openRow(actor, from);
    await actor.click(await screen.findByRole("button", { name: button }));
    expect(await heading(row(to))).toBeInTheDocument();
    expect(screen.getByText(`${to} of 30`)).toBeInTheDocument();
  });
});

describe("records leaving the filter while stepping", () => {
  const remove = (...numbers: number[]) => {
    transactions = transactions.filter((item) => !numbers.map((n) => `r${n}`).includes(item.id));
  };
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

  it("skips none when every record of the first window left while being reviewed", async () => {
    transactions = rows(40);
    const actor = renderListAt(0, 12);
    await openRow(actor, 1);
    for (let n = 1; n <= 12; n += 1) {
      await heading(row(n));
      remove(n);
      await actor.click(await screen.findByRole("button", { name: "Next record" }));
    }
    expect(await heading(row(13))).toBeInTheDocument();
    expect(screen.getByText("1 of 28")).toBeInTheDocument();
    expect(notice()).not.toBeInTheDocument();
  });

  it("says so when no held record is left to check the next window against", async () => {
    transactions = rows(60);
    const actor = renderListAt(12, 12);
    await openRow(actor, 24);
    await screen.findByText("24 of 60");
    remove(...range(13, 24));
    await actor.click(next());
    expect(await heading(row(25))).toBeInTheDocument();
    expect(notice()).toBeInTheDocument();
    // The status mounts with its text, so the buttons describe it too.
    expect(next()).toHaveAccessibleDescription(/of 48 The list changed/);
    expect(previous()).toHaveAccessibleDescription(/of 48 The list changed/);
  });

  it.each([
    ["before the held window", range(1, 15)],
    ["at the end of the held window", range(26, 40)],
    ["at the start of the held window", range(21, 35)]
  ])("reaches the next record exactly when 15 left %s", async (_where, removed) => {
    transactions = rows(60);
    const actor = renderListAt(20, 20);
    await openRow(actor, 40);
    await screen.findByText("40 of 60");
    remove(...removed);
    await actor.click(next());
    expect(await heading(row(41))).toBeInTheDocument();
    expect(notice()).not.toBeInTheDocument();
  });

  it("goes back, not forward, when more than a window left before the held one", async () => {
    transactions = rows(60);
    const actor = renderListAt(20, 5);
    await openRow(actor, 21);
    await screen.findByText("21 of 60");
    remove(...range(1, 15));
    await actor.click(previous());
    expect(await heading(row(20))).toBeInTheDocument();
    expect(screen.getByText("5 of 45")).toBeInTheDocument();
  });

  it("goes back and says so when the whole held window left", async () => {
    transactions = rows(60);
    const actor = renderListAt(20, 12);
    await openRow(actor, 21);
    await screen.findByText("21 of 60");
    remove(...range(21, 32));
    await actor.click(previous());
    expect(await heading(row(20))).toBeInTheDocument();
    expect(notice()).toBeInTheDocument();
  });
});

describe("focus and announcement", () => {
  it("describes both buttons with the position", async () => {
    renderAt({ pathname: "/transactions/bravo", state: { owner: "user-1", from: "/transactions", pager: { ids: ["alpha", "bravo"], offset: 0, total: 2 } } });
    expect(await screen.findByRole("button", { name: "Next record" })).toHaveAccessibleDescription("Bravo 2 of 2");
    expect(previous()).toHaveAccessibleDescription("Bravo 2 of 2");
  });

  it("returns focus to the used button after a failed fetch", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    server.use(
      http.get(`${API_URL}/transactions`, async () => {
        await delay(50);
        return HttpResponse.json({ error: "boom" }, { status: 500 });
      }, { once: true })
    );
    await actor.click(next());
    // A browser drops focus from a button once it is disabled; jsdom does not.
    const back = screen.getByRole("link", { name: "Back" });
    back.focus();
    back.blur();
    expect(document.body).toHaveFocus();
    await screen.findByRole("alert");
    await waitFor(() => expect(next()).toHaveFocus());
  });

  it("keeps focus on the used button when it wraps a shrunk list", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    transactions = transactions.slice(0, 2);
    await actor.click(next());
    await screen.findByText("1 of 2");
    await waitFor(() => expect(next()).toHaveFocus());
  });
});

describe("history left by another user", () => {
  it("does not restore their search", async () => {
    renderAt({
      pathname: "/transactions",
      state: {
        owner: "user-2",
        views: {
          transactions: {
            query: {
              domain: { type: "group", id: "root", connector: "and", children: [{ type: "condition", id: "c", fieldName: "name", operator: "ilike", value: "secret" }] },
              where: { field: "name", op: "ilike", value: "secret" }
            }
          }
        }
      }
    });
    expect(await screen.findByRole("link", { name: /Alpha/ })).toBeInTheDocument();
    expect(screen.queryByText(/secret/)).not.toBeInTheDocument();
  });

  it("does not offer their list's controls", async () => {
    renderAt({ pathname: "/transactions/bravo", state: { owner: "user-2", from: "/transactions", pager: { ids: ["alpha", "bravo"], offset: 0, total: 2 } } });
    expect(await heading("Bravo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next record" })).not.toBeInTheDocument();
  });
});
