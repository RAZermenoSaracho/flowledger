import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, delay, http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import { AuthProvider } from "../../hooks/useAuth";
import { ThemeProvider } from "../../hooks/useTheme";
import { makeNotificationModel } from "../mocks/handlers";
import { server } from "../mocks/server";
import { TestRouter, createTestRouter } from "../utils/TestRouter";

const API_URL = "http://localhost:4000";
const DIALOG = "Discard unsaved changes?";

const user = {
  id: "user-1",
  name: "Jane",
  email: "jane@example.com",
  username: "jane",
  nickname: null,
  identityVisibility: "username_only",
  preferredCurrency: "USD",
  timeZone: "UTC",
  planType: "free",
  mobileSidebarSide: "left",
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z"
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
  accountId: "acc-a",
  categoryId: "food",
  account: { id: "acc-a", name: "Checking" },
  category: { id: "food", name: "Food" },
  createdAt: "",
  updatedAt: ""
});

const account = {
  id: "acc-a",
  name: "Checking",
  type: "checking",
  identifier: "1234",
  currency: "USD",
  initialBalance: "0",
  currentBalance: "0",
  isArchived: false,
  source: "manual",
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z"
};

const group = {
  id: "g-1",
  name: "Home",
  isArchived: false,
  members: [{ userId: "user-1", role: "admin", user }],
  categories: [],
  createdAt: "",
  updatedAt: ""
};

const sharedExpense = {
  id: "se-1",
  title: "Dinner",
  ownerUserId: "user-1",
  totalAmount: "100",
  currency: "USD",
  status: "open",
  participants: [],
  owner: { id: "user-1", username: "jane", nickname: null, displayName: "Jane" },
  createdAt: "",
  updatedAt: ""
};

const model = makeNotificationModel({ id: "nm-1", name: "Plata" });
const transactions = [transaction("alpha", "Alpha"), transaction("bravo", "Bravo")];

function mockApi() {
  const get = (path: string, body: Record<string, unknown>) =>
    http.get(`${API_URL}${path}`, () => HttpResponse.json(body));
  const ok = (method: "post" | "put" | "patch" | "delete", path: string, body: Record<string, unknown> = {}) =>
    http[method](`${API_URL}${path}`, () => HttpResponse.json(body));
  server.use(
    ok("post", "/auth/refresh", { token: "tok", user }),
    ok("post", "/auth/logout"),
    get("/users/me", { user }),
    get("/users/username-availability", { available: true }),
    get("/notifications/unread-count", { count: 0 }),
    get("/notifications", { notifications: [] }),
    get("/transactions/imported/pending-count", { count: 0 }),
    get("/transactions/imported", { data: [], meta: { total: 0 } }),
    get("/transactions", { data: transactions, meta: { total: 2, hasNext: false } }),
    http.get(`${API_URL}/transactions/:id`, ({ params }) =>
      HttpResponse.json({ transaction: transactions.find((row) => row.id === params.id) ?? transaction("new-1", "Fresh") })
    ),
    get("/accounts", { accounts: [account] }),
    get("/categories", { categories: [{ id: "food", name: "Food", type: "expense" }] }),
    get("/groups", { groups: [group] }),
    get("/groups/g-1", { group }),
    get("/groups/g-1/categories", { categories: [] }),
    get("/shared-expenses", { sharedExpenses: [sharedExpense] }),
    get("/shared-expenses/se-1", { sharedExpense }),
    get("/debts", {
      iOwe: [],
      owedToMe: [],
      balances: [],
      pendingSettlementRequests: [],
      approvedSettlementRequests: [],
      settledDebts: [],
      reversalRequests: []
    }),
    get("/notification-models", { data: [model], meta: { total: 1, hasNext: false } }),
    get("/notification-models/nm-1", { model }),
    get("/currencies", { currencies: [], fiat: [], crypto: [] }),
    get("/providers/connectors", { connectors: [] }),
    get("/providers/accounts", { accounts: [] }),
    ok("delete", "/transactions/alpha"),
    ok("delete", "/accounts/acc-a"),
    ok("delete", "/notification-models/nm-1"),
    ok("delete", "/shared-expenses/se-1"),
    ok("delete", "/groups/g-1/members/user-1")
  );
}

let router: ReturnType<typeof createTestRouter>;

function renderAt(...entries: Parameters<typeof createTestRouter>[0] & object) {
  router = createTestRouter(entries);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <TestRouter router={router}>
            <App />
          </TestRouter>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
  return userEvent.setup();
}

type Actor = ReturnType<typeof userEvent.setup>;

const path = () => router.state.location.pathname;
const go = (to: string | number) => act(() => router.navigate(to as string));
const dialogs = () => screen.queryAllByRole("dialog", { name: DIALOG });
/** Every modal on screen, whatever its title. The closed mobile drawer also has the dialog role. */
const modals = () => document.querySelectorAll("dialog");
const field = (name: string | RegExp = "Name") => screen.findByRole("textbox", { name });
const sidebar = (name: string) => screen.getAllByRole("link", { name })[0]!;
const keep = (actor: Actor) => actor.click(screen.getByRole("button", { name: "Keep editing" }));
const discard = (actor: Actor) => actor.click(screen.getByRole("button", { name: "Discard changes" }));

async function edit(actor: Actor, name: string | RegExp = "Name", text = "x") {
  const input = await field(name);
  await waitFor(() => expect(input).not.toHaveValue(""));
  await actor.type(input, text);
  return input;
}

/** Gives a navigation that should not ask the time to finish, then says nothing asked. */
async function expectLeft(to: string) {
  await waitFor(() => expect(path()).toBe(to));
  expect(dialogs()).toHaveLength(0);
}

function unloadIsBlocked() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

const originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");

beforeEach(() => {
  window.localStorage.clear();
  mockApi();
});

afterEach(() => {
  vi.restoreAllMocks();
  if (originalServiceWorker) Object.defineProperty(navigator, "serviceWorker", originalServiceWorker);
  else delete (navigator as unknown as Record<string, unknown>).serviceWorker;
});

describe("unsaved changes: leaving a dirty Form View", () => {
  it("asks on a menu link, keeps the edit and returns focus on Keep editing, then leaves on Discard", async () => {
    const actor = renderAt("/transactions/alpha");
    const input = await edit(actor);

    const link = sidebar("Accounts");
    await actor.click(link);
    expect(dialogs()).toHaveLength(1);
    expect(path()).toBe("/transactions/alpha");

    await keep(actor);
    expect(dialogs()).toHaveLength(0);
    expect(input).toHaveValue("Alphax");
    await waitFor(() => expect(link).toHaveFocus());

    await actor.click(link);
    await discard(actor);
    await expectLeft("/accounts");
  });

  it("treats Escape as Keep editing", async () => {
    const actor = renderAt("/transactions/alpha");
    const input = await edit(actor);
    await actor.click(sidebar("Accounts"));

    fireEvent(screen.getByRole("dialog", { name: DIALOG }), new Event("cancel", { cancelable: true }));

    await waitFor(() => expect(dialogs()).toHaveLength(0));
    expect(path()).toBe("/transactions/alpha");
    expect(input).toHaveValue("Alphax");
  });

  it("asks exactly once on the back arrow", async () => {
    const actor = renderAt("/transactions/alpha");
    await edit(actor);

    await actor.click(screen.getByRole("link", { name: "Back to transactions" }));
    expect(modals()).toHaveLength(1);
    await discard(actor);

    await expectLeft("/transactions");
    expect(modals()).toHaveLength(0);
  });

  it("asks on browser Back and on browser Forward", async () => {
    const actor = renderAt("/transactions", "/transactions/alpha", "/accounts");
    await go(-1);
    const input = await edit(actor);

    await go(-1);
    expect(dialogs()).toHaveLength(1);
    await keep(actor);
    expect(path()).toBe("/transactions/alpha");

    await go(1);
    expect(dialogs()).toHaveLength(1);
    await keep(actor);
    expect(path()).toBe("/transactions/alpha");
    expect(input).toHaveValue("Alphax");

    await go(-1);
    await discard(actor);
    await expectLeft("/transactions");
  });

  it("asks exactly once from the record pager, and shows the next record only after Discard", async () => {
    const actor = renderAt({
      pathname: "/transactions/alpha",
      state: { pager: { ids: ["alpha", "bravo"], offset: 0, total: 2 } }
    });
    const input = await edit(actor);

    const next = screen.getByRole("button", { name: "Next record" });
    await actor.click(next);
    expect(modals()).toHaveLength(1);
    await keep(actor);
    expect(input).toHaveValue("Alphax");
    await waitFor(() => expect(next).toHaveFocus());

    await actor.click(next);
    await discard(actor);
    await expectLeft("/transactions/bravo");
    expect(await field()).toHaveValue("Bravo");
    expect(modals()).toHaveLength(0);
  });

  it("asks when a notification click opens another record, and not when it opens this one", async () => {
    const listeners: ((event: MessageEvent) => void)[] = [];
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        addEventListener: (_: string, listener: (event: MessageEvent) => void) => listeners.push(listener),
        removeEventListener: () => {}
      }
    });
    const click = (url: string) =>
      act(async () => {
        listeners.at(-1)!({ data: { type: "flowledger:navigate", url } } as MessageEvent);
      });
    const actor = renderAt("/transactions/alpha");
    const input = await edit(actor);

    await click("/transactions/alpha?tab=sharing");
    expect(dialogs()).toHaveLength(0);

    await click("/transactions/bravo");
    expect(dialogs()).toHaveLength(1);
    await keep(actor);
    expect(path()).toBe("/transactions/alpha");
    await actor.click(screen.getByRole("tab", { name: "Details" }));
    expect(await field()).toHaveValue("Alphax");
    expect(input).toBeDefined();
  });

  it("leaves the browser's own prompt to closing or reloading the tab", async () => {
    const actor = renderAt("/transactions/alpha");
    await field();
    expect(unloadIsBlocked()).toBe(false);

    await edit(actor);
    expect(unloadIsBlocked()).toBe(true);
  });
});

describe("unsaved changes: nothing to ask", () => {
  it("does not ask with a clean draft, after Cancel, or once a value is changed back", async () => {
    const actor = renderAt("/transactions/alpha");
    const input = await edit(actor);
    await actor.type(input, "{Backspace}");
    await actor.click(sidebar("Accounts"));
    await expectLeft("/accounts");

    await go("/transactions/alpha");
    await edit(actor);
    await actor.click(screen.getByRole("button", { name: "Cancel" }));
    await actor.click(sidebar("Accounts"));
    await expectLeft("/accounts");
  });

  it("does not ask on tabs or other query changes of the same record", async () => {
    const actor = renderAt("/transactions/alpha");
    await edit(actor);

    await actor.click(screen.getByRole("tab", { name: "Sharing" }));
    await go("/transactions/alpha?tab=details&q=1");

    expect(dialogs()).toHaveLength(0);
    expect(await field()).toHaveValue("Alphax");
  });

  it("does not ask after a successful save", async () => {
    server.use(http.put(`${API_URL}/transactions/alpha`, () => HttpResponse.json({ transaction: transactions[0] })));
    server.use(http.patch(`${API_URL}/transactions/alpha`, () => HttpResponse.json({ transaction: transactions[0] })));
    const actor = renderAt("/transactions/alpha");
    await edit(actor);

    await actor.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument());
    await actor.click(sidebar("Accounts"));

    await expectLeft("/accounts");
  });

  it("still asks after a failed save", async () => {
    const fail = () => HttpResponse.json({ error: "Nope" }, { status: 500 });
    server.use(http.put(`${API_URL}/transactions/alpha`, fail), http.patch(`${API_URL}/transactions/alpha`, fail));
    const actor = renderAt("/transactions/alpha");
    const input = await edit(actor);

    await actor.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("alert");
    await actor.click(sidebar("Accounts"));

    expect(dialogs()).toHaveLength(1);
    await keep(actor);
    expect(input).toHaveValue("Alphax");
  });

  it("does not ask when signing out", async () => {
    const actor = renderAt("/transactions/alpha");
    await edit(actor);

    await actor.click(screen.getAllByRole("button", { name: /sign out|log ?out/i })[0]!);

    await expectLeft("/login");
  });

  it("does not ask when the session expires", async () => {
    const expired = () => HttpResponse.json({ error: "expired" }, { status: 401 });
    const actor = renderAt("/transactions/alpha");
    await edit(actor);
    server.use(
      http.post(`${API_URL}/auth/refresh`, expired),
      http.put(`${API_URL}/transactions/alpha`, expired),
      http.patch(`${API_URL}/transactions/alpha`, expired)
    );

    await actor.click(screen.getByRole("button", { name: "Save" }));

    await expectLeft("/login");
  });
});

describe("unsaved changes: redirects after create, delete and leave", () => {
  it("does not ask when a new account is saved and opened", async () => {
    server.use(http.post(`${API_URL}/accounts`, () => HttpResponse.json({ account })));
    const actor = renderAt("/accounts/new");
    await actor.type(await field(), "Wallet");

    await actor.click(screen.getByRole("button", { name: "Save" }));

    await expectLeft("/accounts/acc-a");
  });

  it("does not ask when a new notification model is saved and opened", async () => {
    server.use(http.post(`${API_URL}/notification-models`, () => HttpResponse.json({ model })));
    const actor = renderAt("/notification-models/new");
    await actor.type(await field(), "Bank");

    await actor.click(screen.getByRole("button", { name: "Save" }));

    await expectLeft("/notification-models/nm-1");
  });

  it("does not ask when a new transaction is saved and opened", async () => {
    server.use(
      http.post(`${API_URL}/transactions`, () => HttpResponse.json({ transaction: transaction("new-1", "Fresh") }))
    );
    const actor = renderAt("/transactions/new?type=expense&amount=5&accountId=acc-a&categoryId=food");
    await actor.type(await field(), "Fresh");

    await actor.click(screen.getByRole("button", { name: "Save" }));

    await expectLeft("/transactions/new-1");
  });

  it("asks while a create is still in flight, then never redirects from the form that was left", async () => {
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.post(`${API_URL}/accounts`, async () => {
        await released;
        return HttpResponse.json({ account });
      })
    );
    const actor = renderAt("/accounts/new");
    await actor.type(await field(), "Wallet");
    await actor.click(screen.getByRole("button", { name: "Save" }));

    await actor.click(sidebar("Transactions"));
    expect(dialogs()).toHaveLength(1);
    await discard(actor);
    await expectLeft("/transactions");
    await go("/transactions/alpha");
    const input = await edit(actor);

    release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));

    expect(dialogs()).toHaveLength(0);
    expect(path()).toBe("/transactions/alpha");
    expect(input).toHaveValue("Alphax");
  });

  it("still asks on browser Back to an entry a redirect created", async () => {
    server.use(http.post(`${API_URL}/accounts`, () => HttpResponse.json({ account })));
    const actor = renderAt("/accounts/new");
    await actor.type(await field(), "Wallet");
    await actor.click(screen.getByRole("button", { name: "Save" }));
    await expectLeft("/accounts/acc-a");
    await go("/accounts/new");
    await actor.type(await field(), "Second");

    await go(-1);

    expect(dialogs()).toHaveLength(1);
  });

  const confirmation = () => screen.getByRole("dialog", { name: /\?$/ });

  async function deleteFromMenu(actor: Actor, item: string) {
    await actor.click(screen.getByRole("button", { name: "Record actions" }));
    await actor.click(screen.getByRole("menuitem", { name: item }));
  }
  const confirm = async (actor: Actor, name: string) =>
    actor.click(within(confirmation()).getByRole("button", { name }));

  it("does not ask again when a transaction with edits is deleted", async () => {
    const actor = renderAt("/transactions/alpha");
    await edit(actor);

    await deleteFromMenu(actor, "Delete");
    await confirm(actor, "Delete transaction");

    await expectLeft("/transactions");
  });

  it("does not ask again when an account with edits is deleted", async () => {
    const actor = renderAt("/accounts/acc-a");
    await edit(actor);

    await deleteFromMenu(actor, "Delete");
    await actor.type(within(confirmation()).getByRole("textbox"), "Checking");
    await confirm(actor, "Delete account");

    await expectLeft("/accounts");
  });

  it("does not ask again when a notification model with edits is deleted", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const actor = renderAt("/notification-models/nm-1");
    await edit(actor);

    await deleteFromMenu(actor, "Delete");

    await expectLeft("/notification-models");
  });

  it("does not ask again when a group with edits is left", async () => {
    const actor = renderAt("/groups/g-1");
    await edit(actor);

    await deleteFromMenu(actor, "Leave group");
    await confirm(actor, "Leave group");

    await expectLeft("/groups");
  });

  it.each(["Archive", "Leave group"])("still asks on the back arrow of a group reopened after %s", async (item) => {
    server.use(http.post(`${API_URL}/groups/g-1/archive`, () => HttpResponse.json({ group })));
    const actor = renderAt("/groups/g-1");
    await field();
    await deleteFromMenu(actor, item);
    if (item === "Leave group") await confirm(actor, "Leave group");
    await expectLeft("/groups");
    await actor.click(await screen.findByRole("link", { name: /Home/ }));
    await edit(actor);

    await actor.click(screen.getByRole("link", { name: "Back to groups" }));

    expect(modals()).toHaveLength(1);
    expect(path()).toBe("/groups/g-1");
  });

  it("does not ask again when a shared expense with edits is deleted", async () => {
    const actor = renderAt("/debts/shared-expenses/se-1");
    await edit(actor, "Title");

    await deleteFromMenu(actor, "Delete shared expense");
    await actor.type(within(confirmation()).getByRole("textbox"), "Dinner");
    await confirm(actor, "Delete shared expense");

    await expectLeft("/debts");
  });
});

describe("unsaved changes: every Form View with a draft", () => {
  it.each([
    ["/transactions/alpha", "Name"],
    ["/transactions/new", "Name"],
    ["/accounts/acc-a", "Name"],
    ["/accounts/new", "Name"],
    ["/notification-models/nm-1", "Name"],
    ["/notification-models/new", "Name"],
    ["/groups/g-1", "Name"],
    ["/debts/shared-expenses/se-1", "Title"],
    ["/profile", /^Name/]
  ])("%s asks before leaving", async (entry, name) => {
    const actor = renderAt(entry);
    await delay(100);
    await actor.type(await field(name), "x");

    await actor.click(sidebar("Reports"));

    expect(dialogs()).toHaveLength(1);
    expect(path()).toBe(entry);
  });
});

describe("routes under the data router", () => {
  it.each([
    ["/shared-expenses", "/debts?tab=sharedExpenses"],
    ["/profile/developer", "/profile?tab=security"],
    ["/profile/edit", "/profile"],
    ["/notification-library", "/notification-models?tab=public"],
    ["/transactions/alpha/edit", "/transactions/alpha"],
    ["/no-such-page", "/"],
    ["/oauth/authorize?client_id=c", "/oauth/authorize?client_id=c"]
  ])("%s resolves", async (entry, expected) => {
    server.use(http.all(`${API_URL}/*`, () => HttpResponse.json({ error: "Not found" }, { status: 404 })));
    mockApi();

    renderAt(entry);

    await waitFor(() => {
      const { pathname, search } = router.state.location;
      expect(pathname + search).toBe(expected);
    });
  });
});

describe("unsaved changes: leaving while a save is in flight", () => {
  function hold(method: "post" | "put", path: string, body: Record<string, unknown>) {
    const held = { release: () => {} };
    const released = new Promise<void>((resolve) => (held.release = resolve));
    server.use(
      http[method](`${API_URL}${path}`, async () => {
        await released;
        return HttpResponse.json(body);
      })
    );
    return held;
  }

  async function createAndTypeOn() {
    let posts = 0;
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.post(`${API_URL}/accounts`, async () => {
        posts += 1;
        await released;
        return HttpResponse.json({ account });
      })
    );
    const actor = renderAt("/accounts/new");
    await actor.type(await field(), "Wallet");
    await actor.click(screen.getByRole("button", { name: "Save" }));
    await actor.type(await field(), " two");
    await actor.click(sidebar("Groups"));
    return { actor, release, posts: () => posts };
  }

  it.each([
    ["Open saved record", "/accounts/acc-a"],
    ["Discard changes", "/groups"]
  ])("after a create with text typed during it, %s leaves the create form without a second record", async (button, to) => {
    const { actor, release, posts } = await createAndTypeOn();
    release();

    await waitFor(() => expect(dialogs()[0]).toHaveTextContent("Saved. What you typed while saving will be lost."));
    expect(screen.queryByRole("button", { name: "Keep editing" })).not.toBeInTheDocument();
    await actor.click(screen.getByRole("button", { name: button }));

    await waitFor(() => expect(path()).toBe(to));
    await waitFor(() => expect(dialogs()).toHaveLength(0));
    expect(posts()).toBe(1);
  });

  it("opens the new record when the user keeps editing and the create then succeeds", async () => {
    const { actor, release, posts } = await createAndTypeOn();
    await keep(actor);
    release();

    await expectLeft("/accounts/acc-a");
    expect(posts()).toBe(1);
  });

  it("keeps the edits and keeps asking when the save fails with the dialog open", async () => {
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.put(`${API_URL}/transactions/alpha`, async () => {
        await released;
        return HttpResponse.json({ error: "Server down" }, { status: 500 });
      })
    );
    const actor = renderAt("/transactions/alpha");
    const input = await edit(actor);
    await actor.click(screen.getByRole("button", { name: "Save" }));
    await actor.click(sidebar("Groups"));
    release();

    await waitFor(() => expect(dialogs()[0]).toHaveTextContent("Your edits will be lost."));
    await keep(actor);
    expect(path()).toBe("/transactions/alpha");
    expect(input).toHaveValue("Alphax");
    expect(unloadIsBlocked()).toBe(true);
  });

  it("does not prompt on tab close for a clean form, nor after a successful save", async () => {
    server.use(http.put(`${API_URL}/transactions/alpha`, () => HttpResponse.json({ transaction: transactions[0] })));
    const actor = renderAt("/transactions/alpha");
    await waitFor(async () => expect(await field()).toHaveValue("Alpha"));
    expect(unloadIsBlocked()).toBe(false);
    await edit(actor);
    expect(unloadIsBlocked()).toBe(true);
    await actor.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(unloadIsBlocked()).toBe(false));
  });

  it.each([
    ["an edit", "/transactions/alpha", "put", "/transactions/alpha", { transaction: transactions[0] }],
    ["a new record", "/accounts/new", "post", "/accounts", { account }]
  ] as const)(
    "says %s may still be saved, then goes where the user was heading once it is",
    async (_, entry, method, apiPath, body) => {
      const held = hold(method, apiPath, body);
      const actor = renderAt(entry);
      if (entry === "/accounts/new") await actor.type(await field(), "Wallet");
      else await edit(actor);
      await actor.click(screen.getByRole("button", { name: "Save" }));

      await actor.click(sidebar("Groups"));
      expect(dialogs()[0]).toHaveTextContent("may still be saved");
      held.release();

      await waitFor(() => expect(dialogs()).toHaveLength(0));
      expect(path()).toBe("/groups");
      await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
      expect(path()).toBe("/groups");
    }
  );
});

