import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, delay, http } from "msw";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { AuthProvider } from "../../hooks/useAuth";
import { AppLayout } from "../../layout/AppLayout";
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
      <MemoryRouter initialEntries={[entry]}>
        <AuthProvider>
          <HistoryBack />
          <Routes>
            <Route element={<AppLayout />}>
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
      </MemoryRouter>
    </QueryClientProvider>
  );
  return userEvent.setup();
}

const next = () => screen.getByRole("button", { name: "Next record" });
const previous = () => screen.getByRole("button", { name: "Previous record" });
const heading = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });
const open = async (actor: ReturnType<typeof userEvent.setup>, name: RegExp) =>
  actor.click(await screen.findByRole("link", { name }));

/** Two records per window, so the third record sits past a page edge. */
const smallPages = () => window.localStorage.setItem("flowledger:list-limit:transactions", "2");

beforeEach(() => {
  window.localStorage.clear();
  transactions = names.map((name) => transaction(slug(name), name));
  listQueries = [];
  mockApi();
});

describe("previous and next on a transaction", () => {
  it("follows the filtered list, keeps focus on the used button and stops at the ends", async () => {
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
    expect(next()).toBeDisabled();
    // The used button is disabled at the end, so focus moves to the other one.
    expect(previous()).toHaveFocus();

    await actor.click(previous());
    await actor.click(await screen.findByRole("button", { name: "Previous record" }));
    expect(await heading("Cafe one")).toBeInTheDocument();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    expect(previous()).toBeDisabled();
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

  it("stops when the list has shrunk since it was opened", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    transactions = transactions.slice(0, 2);

    await actor.click(next());
    expect(await screen.findByText("2 of 2")).toBeInTheDocument();
    expect(next()).toBeDisabled();
    expect(screen.getByRole("heading", { level: 1, name: "Bravo" })).toBeInTheDocument();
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
    renderAt({ pathname: "/transactions/bravo", state: { from: "/transactions", pager: { ids: ["alpha", "bravo"], offset: 0, total: 2 } } });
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
    const before = listQueries.length;

    await actor.dblClick(next());
    expect(await heading("Charlie")).toBeInTheDocument();
    expect(listQueries.length).toBe(before + 1);
  });

  it("confirms at the moment of moving when the user edited while the window loaded", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    server.use(
      http.get(`${API_URL}/transactions`, async () => {
        await delay(50);
        return HttpResponse.json({ data: [transactions[2]], meta: { total: 5 } });
      }, { once: true })
    );

    await actor.click(next());
    await actor.type(screen.getByLabelText("Name"), " edited");

    await actor.click(await screen.findByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Bravo edited");
  });

  it("does not move a user who left while the window was loading", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    server.use(
      http.get(`${API_URL}/transactions`, async () => {
        await delay(50);
        return HttpResponse.json({ data: [transactions[2]], meta: { total: 5 } });
      }, { once: true })
    );

    await actor.click(next());
    await actor.click(screen.getByRole("link", { name: "Back" }));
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
    renderAt({ pathname: "/transactions", state: { views: { transactions: { query, offset: 2 } } } });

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
