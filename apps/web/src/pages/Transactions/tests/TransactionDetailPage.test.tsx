import {
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { Link, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../../../hooks/useAuth";
import { server } from "../../../tests/mocks/server";
import type { Group } from "../../../types/groups.types";
import type { Transaction } from "../../../types/transactions.types";
import { TransactionEditRedirect } from "../components/TransactionEditRedirect";
import { TransactionDetailPage } from "../TransactionDetailPage";
import { TestRouter } from "../../../tests/utils/TestRouter";

const API_URL = "http://localhost:4000";

function makeTransaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "tx-1",
    name: "Groceries",
    amount: "42.5",
    executionCurrency: "USD",
    exchangeRate: 1,
    amountInPreferredCurrency: 42.5,
    valueCurrency: "USD",
    type: "expense",
    date: "2026-05-31T21:33:15.979Z",
    accountId: "acc-1",
    categoryId: "cat-1",
    account: { id: "acc-1", name: "Checking" } as Transaction["account"],
    category: { id: "cat-1", name: "Groceries" } as Transaction["category"],
    createdAt: "",
    updatedAt: "",
    ...overrides
  };
}

function makeGroup(overrides: Partial<Group> = {}): Group {
  const member = (id: string, name: string, role: "admin" | "member") => ({
    id: `m-${id}`,
    groupId: "group-1",
    userId: id,
    role,
    user: { id, username: name.toLowerCase(), displayName: name },
    createdAt: "",
    updatedAt: ""
  });
  return {
    id: "group-1",
    name: "Roommates",
    ownerUserId: "user-1",
    isArchived: false,
    members: [
      member("user-1", "Jane", "admin"),
      member("user-2", "Sam", "member")
    ],
    categories: [],
    createdAt: "",
    updatedAt: "",
    ...overrides
  } as Group;
}

const ACCOUNTS = [
  {
    id: "acc-1",
    name: "Checking",
    type: "checking",
    currency: "USD",
    initialBalance: 0,
    isArchived: false,
    createdAt: "",
    updatedAt: ""
  },
  {
    id: "acc-2",
    name: "Savings",
    type: "savings",
    currency: "EUR",
    initialBalance: 0,
    isArchived: false,
    createdAt: "",
    updatedAt: ""
  }
];
const CATEGORIES = [
  {
    id: "cat-1",
    name: "Groceries",
    type: "expense",
    isArchived: false,
    createdAt: "",
    updatedAt: ""
  },
  {
    id: "cat-2",
    name: "Salary",
    type: "income",
    isArchived: false,
    createdAt: "",
    updatedAt: ""
  }
];

function mockBaseline({
  transaction = makeTransaction() as Transaction | null,
  groups = [] as Group[]
} = {}) {
  server.use(
    http.post(`${API_URL}/auth/refresh`, () =>
      HttpResponse.json({
        token: "tok",
        user: {
          id: "user-1",
          name: "Jane",
          email: "jane@example.com",
          planType: "free",
          mobileSidebarSide: "left",
          createdAt: "",
          updatedAt: ""
        }
      })
    ),
    http.get(`${API_URL}/transactions/tx-1`, () =>
      transaction
        ? HttpResponse.json({ transaction })
        : HttpResponse.json(
            { message: "Transaction not found" },
            { status: 404 }
          )
    ),
    http.get(`${API_URL}/accounts`, () =>
      HttpResponse.json({ accounts: ACCOUNTS })
    ),
    http.get(`${API_URL}/categories`, () =>
      HttpResponse.json({ categories: CATEGORIES })
    ),
    http.get(`${API_URL}/groups`, () => HttpResponse.json({ groups })),
    http.get(`${API_URL}/currencies`, () =>
      HttpResponse.json({
        currencies: [{ code: "USD", name: "US Dollar" }],
        fiat: [{ code: "USD", name: "US Dollar" }],
        crypto: []
      })
    )
  );
}

function mockPut(response: () => Response) {
  const state: { body: Record<string, unknown> | null; calls: number } = {
    body: null,
    calls: 0
  };
  server.use(
    http.put(`${API_URL}/transactions/tx-1`, async ({ request }) => {
      state.calls += 1;
      state.body = (await request.json()) as Record<string, unknown>;
      return response();
    })
  );
  return state;
}

function mockPost(response: () => Response) {
  const state: { body: Record<string, unknown> | null; calls: number } = {
    body: null,
    calls: 0
  };
  server.use(
    http.post(`${API_URL}/transactions`, async ({ request }) => {
      state.calls += 1;
      state.body = (await request.json()) as Record<string, unknown>;
      return response();
    })
  );
  return state;
}

function renderPage(entry = "/transactions/tx-1", state?: unknown) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TestRouter initialEntries={[{ pathname: entry.split("?")[0], search: entry.includes("?") ? `?${entry.split("?")[1]}` : "", state }]}>
        <AuthProvider>
          <Link to="/transactions">Leave the form</Link>
          <Routes>
            <Route
              path="/transactions"
              element={<div>Transactions list</div>}
            />
            <Route
              path="/transactions/new"
              element={<TransactionDetailPage />}
            />
            <Route
              path="/transactions/:id"
              element={<TransactionDetailPage />}
            />
            <Route
              path="/transactions/:id/edit"
              element={<TransactionEditRedirect />}
            />
          </Routes>
        </AuthProvider>
      </TestRouter>
    </QueryClientProvider>
  );
}

function sharedTransaction(overrides: Record<string, unknown> = {}) {
  return makeTransaction({
    sharedExpense: {
      id: "se-1",
      transactionId: "tx-1",
      ownerUserId: "user-1",
      title: "Dinner split",
      totalAmount: "42.5",
      status: "open",
      participants: [
        {
          id: "p1",
          userId: "user-2",
          participantName: "@sam",
          currency: "USD",
          shareAmount: "20",
          paidAmount: "10",
          status: "partial",
          acceptance: "accepted"
        },
        {
          id: "p2",
          userId: "user-3",
          participantName: "@kim",
          currency: "USD",
          shareAmount: "10",
          paidAmount: "0",
          status: "pending",
          acceptance: "proposed"
        }
      ],
      createdAt: "",
      updatedAt: "",
      ...overrides
    } as Transaction["sharedExpense"]
  });
}

const saveButton = () => screen.getByRole("button", { name: "Save" });
const cancelButton = () => screen.getByRole("button", { name: "Cancel" });
const setDate = (value: string) =>
  fireEvent.change(screen.getByLabelText("Date and time"), {
    target: { value }
  });

async function loaded() {
  await waitFor(() =>
    expect(screen.getByLabelText("Name")).toHaveValue("Groceries")
  );
}

const DELETE_MESSAGE = "cannot be restored";

describe("TransactionDetailPage (existing transaction)", () => {
  const originalTz = process.env.TZ;

  beforeEach(() => {
    process.env.TZ = "America/Mexico_City";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    process.env.TZ = originalTz;
  });

  it.each(["/debts", "/groups/group-1?tab=debts"])("uses the safe back origin %s", async (from) => {
    mockBaseline();
    renderPage("/transactions/tx-1", { from });
    await loaded();
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", from);
  });

  it.each([undefined, { from: "//evil.com" }, { from: "https://x" }])(
    "falls back for router state %j",
    async (state) => {
      mockBaseline();
      renderPage("/transactions/tx-1", state);
      await loaded();
      expect(screen.getByRole("link", { name: "Back to transactions" })).toHaveAttribute("href", "/transactions");
    }
  );

  it("shows a loading message before the transaction loads", () => {
    mockBaseline();
    renderPage();
    expect(screen.getByText("Loading transaction...")).toBeInTheDocument();
  });

  it("pre-fills the fields without an Edit button", async () => {
    mockBaseline();
    renderPage();

    await loaded();
    expect(screen.getByLabelText("Amount")).toHaveValue(42.5);
    expect(screen.getByLabelText("Date and time")).toHaveValue(
      "2026-05-31T15:33"
    );
    expect(
      screen.getByRole("heading", { name: "Groceries" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Edit" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Save" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancel" })
    ).not.toBeInTheDocument();
  });

  it("shows Save and Cancel on the first change", async () => {
    mockBaseline();
    const user = userEvent.setup();
    renderPage();

    await loaded();
    await user.type(screen.getByLabelText("Notes"), "n");

    expect(saveButton()).toBeEnabled();
    expect(cancelButton()).toBeEnabled();
  });

  it("sends one update with every changed field, then stays on the view", async () => {
    mockBaseline();
    const put = mockPut(() =>
      HttpResponse.json({ transaction: makeTransaction() })
    );
    const user = userEvent.setup();
    renderPage();

    await loaded();
    await user.clear(screen.getByLabelText("Name"));
    await user.type(screen.getByLabelText("Name"), "New name");
    await user.selectOptions(screen.getByLabelText("Account"), "acc-2");
    await user.click(saveButton());

    await waitFor(() => expect(put.calls).toBe(1));
    expect(put.body).toMatchObject({
      name: "New name",
      accountId: "acc-2",
      executionCurrency: "EUR"
    });
    expect(put.body).not.toHaveProperty("amount");
    expect(put.body).not.toHaveProperty("sharedExpense");
    expect(screen.queryByText("Transactions list")).not.toBeInTheDocument();
  });

  it("Cancel restores the stored values immediately and hides Save and Cancel", async () => {
    mockBaseline();
    const put = mockPut(() =>
      HttpResponse.json({ transaction: makeTransaction() })
    );
    const user = userEvent.setup();
    renderPage();

    await loaded();
    await user.type(screen.getByLabelText("Name"), "!");
    await user.click(cancelButton());

    expect(screen.getByLabelText("Name")).toHaveValue("Groceries");
    expect(
      screen.queryByRole("button", { name: "Save" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancel" })
    ).not.toBeInTheDocument();
    expect(put.calls).toBe(0);
  });

  it("shows not-found for a missing or foreign transaction", async () => {
    mockBaseline({ transaction: null });
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "Transaction not found" })
    ).toBeInTheDocument();
  });

  it("shows a pending-classification message when account/category is missing", async () => {
    mockBaseline({
      transaction: makeTransaction({ categoryId: null, category: null })
    });
    renderPage();

    expect(
      await screen.findByText(
        "Pending classification: add a category and account."
      )
    ).toBeInTheDocument();
  });

  it("shows From/To account fields for a transfer", async () => {
    mockBaseline({
      transaction: makeTransaction({
        type: "transfer",
        categoryId: null,
        category: null,
        transferToAccountId: "acc-2"
      })
    });
    renderPage();

    await waitFor(() =>
      expect(screen.getByLabelText("From account")).toHaveValue("acc-1")
    );
    expect(screen.getByLabelText("To account")).toHaveValue("acc-2");
  });

  it("shows the amount in the user's currency when it differs", async () => {
    mockBaseline({
      transaction: makeTransaction({
        executionCurrency: "EUR",
        amountInPreferredCurrency: 46
      })
    });
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({
          token: "tok",
          user: {
            id: "user-1",
            name: "Jane",
            email: "jane@example.com",
            preferredCurrency: "USD",
            planType: "free",
            mobileSidebarSide: "left",
            createdAt: "",
            updatedAt: ""
          }
        })
      )
    );
    renderPage();

    await waitFor(() => expect(screen.getByLabelText("Value in USD")).toHaveValue(46));
  });

  it("deletes the transaction after confirmation and navigates back to the list", async () => {
    mockBaseline();
    let deleted = false;
    server.use(
      http.delete(`${API_URL}/transactions/tx-1`, () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      })
    );
    const user = userEvent.setup();
    renderPage();

    await loaded();
    await user.click(screen.getByRole("button", { name: "Record actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete transaction?" });
    expect(dialog).toHaveTextContent(DELETE_MESSAGE);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete transaction" }));

    await waitFor(() => expect(deleted).toBe(true));
    expect(await screen.findByText("Transactions list")).toBeInTheDocument();
  });

  it("shows the server's message when the delete is refused and stays on the page", async () => {
    mockBaseline();
    server.use(
      http.delete(`${API_URL}/transactions/tx-1`, () =>
        HttpResponse.json({ message: "Cannot delete right now" }, { status: 409 })
      )
    );
    const user = userEvent.setup();
    renderPage();

    await loaded();
    await user.click(screen.getByRole("button", { name: "Record actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete transaction?" });
    expect(dialog).toHaveTextContent(DELETE_MESSAGE);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete transaction" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Cannot delete right now");
    expect(screen.queryByText("Transactions list")).not.toBeInTheDocument();
  });

  it("does not delete when the confirmation is dismissed", async () => {
    mockBaseline();
    let deleted = false;
    server.use(
      http.delete(`${API_URL}/transactions/tx-1`, () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      })
    );
    const user = userEvent.setup();
    renderPage();

    await loaded();
    await user.click(screen.getByRole("button", { name: "Record actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    await screen.findByRole("dialog", { name: "Delete transaction?" });
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(deleted).toBe(false);
  });

  it("Reset to now sets the field to the current local date and time", async () => {
    mockBaseline();
    const user = userEvent.setup();
    renderPage();
    await loaded();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-11-06T03:07:00.000Z"));

    await user.click(screen.getByRole("button", { name: "Reset to now" }));

    expect(screen.getByLabelText("Date and time")).toHaveValue(
      "2026-11-05T21:07"
    );
  });

  describe("date in the update request", () => {
    async function saveWithDate(
      change: (() => void) | null,
      transaction: Transaction = makeTransaction()
    ) {
      mockBaseline({ transaction });
      const put = mockPut(() => HttpResponse.json({ transaction }));
      const user = userEvent.setup();
      renderPage();
      await loaded();
      change?.();
      await user.type(screen.getByLabelText("Notes"), "n");
      await user.click(saveButton());
      await waitFor(() => expect(put.calls).toBe(1));
      return put.body!;
    }

    it("omits date when the field is unchanged", async () => {
      expect(await saveWithDate(null)).not.toHaveProperty("date");
    });

    it("omits date when the field is changed and restored", async () => {
      const body = await saveWithDate(() => {
        setDate("2026-06-02T15:33");
        setDate("2026-05-31T15:33");
      });
      expect(body).not.toHaveProperty("date");
    });

    it("keeps the local time and sub-minute precision when only the date changes", async () => {
      const body = await saveWithDate(() => setDate("2026-06-02T15:33"));
      expect(body.date).toBe("2026-06-02T21:33:15.979Z");
    });

    it("keeps the local date and sub-minute precision when only the time changes", async () => {
      const body = await saveWithDate(() => setDate("2026-05-31T16:45"));
      expect(body.date).toBe("2026-05-31T22:45:15.979Z");
    });

    it("keeps the local time of day across a DST change", async () => {
      process.env.TZ = "America/Los_Angeles";
      const body = await saveWithDate(
        () => setDate("2026-03-09T09:00"),
        makeTransaction({ date: "2026-03-07T17:00:00.000Z" })
      );
      expect(body.date).toBe("2026-03-09T16:00:00.000Z");
    });
  });

  it("offers to enter the value by hand for a transaction saved without a price", async () => {
    const transaction = makeTransaction({ executionCurrency: "EUR", exchangeRate: null, amountInPreferredCurrency: null, valueCurrency: null, accountId: null, account: null });
    mockBaseline({ transaction });
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "tok", user: { id: "user-1", name: "Jane", email: "jane@example.com", preferredCurrency: "USD" } })
      )
    );
    const put = mockPut(() => HttpResponse.json({ transaction }));
    const user = userEvent.setup();
    renderPage();
    await loaded();

    expect(await screen.findByText(/Price unavailable\./)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Value in /), "55.5");
    await user.click(saveButton());

    await waitFor(() => expect(put.calls).toBe(1));
    expect(put.body).toEqual({ amountInPreferredCurrency: "55.5", valueCurrency: "USD" });
  });

  it("says that a stored value has an unknown currency instead of assuming the preferred one", async () => {
    const transaction = makeTransaction({ executionCurrency: "EUR", amountInPreferredCurrency: 199.58, valueCurrency: null, accountId: null, account: null });
    mockBaseline({ transaction });
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "tok", user: { id: "user-1", name: "Jane", email: "jane@example.com", preferredCurrency: "USD" } })
      )
    );
    renderPage();
    await loaded();

    await waitFor(() => expect(screen.getByLabelText("Value (unknown currency)")).toHaveValue(199.58));
    expect(screen.getByText(/currency of this value was not recorded/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Value in /)).not.toBeInTheDocument();
  });

  it.each([
    ["sends a corrected value in the stored currency", "Value in MXN", "60", { amountInPreferredCurrency: "60", valueCurrency: "MXN" }],
    ["does not resend the value when another field changes", "Notes", "n", { notes: "n" }]
  ])("keeps the stored value editable and %s", async (_, label, text, body) => {
    const transaction = makeTransaction({ executionCurrency: "EUR", amountInPreferredCurrency: 46, valueCurrency: "MXN", accountId: null, account: null });
    mockBaseline({ transaction });
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "tok", user: { id: "user-1", name: "Jane", email: "jane@example.com", preferredCurrency: "USD" } })
      )
    );
    const put = mockPut(() => HttpResponse.json({ transaction }));
    const user = userEvent.setup();
    renderPage();
    await loaded();

    await waitFor(() => expect(screen.getByLabelText("Value in MXN")).toHaveValue(46));
    expect(screen.queryByText(/Price unavailable/)).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText(label));
    await user.type(screen.getByLabelText(label), text);
    await user.click(saveButton());

    await waitFor(() => expect(put.calls).toBe(1));
    expect(put.body).toEqual(body);
  });

  describe("date display", () => {
    it.each(["America/Mexico_City", "Pacific/Kiritimati"])(
      "shows the local date and time in %s",
      async (zone) => {
        process.env.TZ = zone;
        const date = "2026-11-06T03:00:00.000Z";
        mockBaseline({ transaction: makeTransaction({ date }) });
        renderPage();

        const expected = new Date(date).toLocaleString(undefined, {
          timeZone: zone,
          year: "numeric",
          month: "numeric",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit"
        });
        expect(
          await screen.findByText(
            new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          )
        ).toBeInTheDocument();
      }
    );

    it("shows the time and the zone label for a linked provider date at UTC noon", async () => {
      const date = "2026-06-04T12:00:00.000Z";
      mockBaseline({
        transaction: makeTransaction({
          date,
          providerImportedTransaction: { transactionDate: date }
        })
      });
      renderPage();

      const shown = new Date(date).toLocaleString(undefined, {
        timeZone: "America/Mexico_City",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit"
      });
      expect(
        await screen.findByText(
          new RegExp(`· ${shown.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\S+$`)
        )
      ).toBeInTheDocument();
    });
  });

  describe("coupled fields", () => {
    it("switching to transfer shows From/To fields and hides category and group", async () => {
      mockBaseline();
      const user = userEvent.setup();
      renderPage();

      await loaded();
      await user.selectOptions(screen.getByLabelText("Type"), "transfer");

      expect(screen.getByLabelText("From account")).toBeInTheDocument();
      expect(screen.getByLabelText("To account")).toBeInTheDocument();
      expect(screen.queryByLabelText("Category")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("Group")).not.toBeInTheDocument();
    });

    it("blocks Save and flags the destination for a transfer without a To account", async () => {
      mockBaseline();
      const put = mockPut(() =>
        HttpResponse.json({ transaction: makeTransaction() })
      );
      const user = userEvent.setup();
      renderPage();

      await loaded();
      await user.selectOptions(screen.getByLabelText("Type"), "transfer");
      await user.click(saveButton());

      expect(
        await screen.findByText("To account is required for transfers")
      ).toBeInTheDocument();
      expect(saveButton()).toBeDisabled();
      expect(put.calls).toBe(0);
    });

    it("excludes the other transfer account from each dropdown", async () => {
      mockBaseline();
      const user = userEvent.setup();
      renderPage();

      await loaded();
      await user.selectOptions(screen.getByLabelText("Type"), "transfer");
      await user.selectOptions(screen.getByLabelText("To account"), "acc-2");

      expect(
        within(screen.getByLabelText("From account")).queryByRole("option", {
          name: "Savings"
        })
      ).not.toBeInTheDocument();
      expect(
        within(screen.getByLabelText("To account")).queryByRole("option", {
          name: "Checking"
        })
      ).not.toBeInTheDocument();
    });

    it("sends the type-coupled fields when switching to transfer", async () => {
      mockBaseline();
      server.use(
        http.get(`${API_URL}/currencies/rate`, () =>
          HttpResponse.json({ from: "USD", to: "EUR", rate: 0.9 })
        )
      );
      const put = mockPut(() =>
        HttpResponse.json({ transaction: makeTransaction() })
      );
      const user = userEvent.setup();
      renderPage();

      await loaded();
      await user.selectOptions(screen.getByLabelText("Type"), "transfer");
      await user.selectOptions(screen.getByLabelText("To account"), "acc-2");
      const received = screen.getByLabelText("Amount received");
      await waitFor(() => expect(received).toHaveValue(38.25));
      await user.clear(received);
      await user.type(received, "38");
      await user.click(saveButton());

      await waitFor(() => expect(put.calls).toBe(1));
      expect(put.body).toMatchObject({
        type: "transfer",
        transferToAccountId: "acc-2",
        destinationAmount: "38",
        categoryId: null,
        groupId: null
      });
    });

    it("only shows categories matching the selected transaction type", async () => {
      mockBaseline();
      renderPage();

      await waitFor(() =>
        expect(screen.getByLabelText("Category")).toHaveValue("cat-1")
      );
      expect(
        screen.getByRole("option", { name: "Groceries" })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("option", { name: "Salary" })
      ).not.toBeInTheDocument();
    });

    it("switching type clears a category that no longer matches", async () => {
      mockBaseline();
      const user = userEvent.setup();
      renderPage();

      await waitFor(() =>
        expect(screen.getByLabelText("Category")).toHaveValue("cat-1")
      );
      await user.selectOptions(screen.getByLabelText("Type"), "income");

      expect(screen.getByLabelText("Category")).toHaveValue("");
    });

    it("selecting a group clears the category", async () => {
      mockBaseline({ groups: [makeGroup()] });
      const user = userEvent.setup();
      renderPage();

      await waitFor(() =>
        expect(screen.getByLabelText("Category")).toHaveValue("cat-1")
      );
      await user.selectOptions(screen.getByLabelText("Group"), "group-1");

      expect(screen.getByLabelText("Category")).toHaveValue("");
    });
  });

  describe("validation and server errors", () => {
    it("shows the server's amount error on the amount field and keeps the draft", async () => {
      mockBaseline();
      const put = mockPut(() =>
        HttpResponse.json(
          {
            message: "Amount cannot be below the sum of participant shares",
            issues: {
              formErrors: [],
              fieldErrors: {
                amount: ["Amount cannot be below the sum of participant shares"]
              }
            }
          },
          { status: 400 }
        )
      );
      const user = userEvent.setup();
      renderPage();

      await loaded();
      await user.clear(screen.getByLabelText("Amount"));
      await user.type(screen.getByLabelText("Amount"), "5");
      await user.click(saveButton());

      await waitFor(() => expect(put.calls).toBe(1));
      expect(
        (
          await screen.findAllByText(
            "Amount cannot be below the sum of participant shares"
          )
        ).length
      ).toBeGreaterThan(0);
      expect(screen.getByLabelText("Amount")).toHaveValue(5);
    });

    it("keeps the draft and allows a retry after a network failure", async () => {
      mockBaseline();
      let fail = true;
      const put = mockPut(() =>
        fail
          ? HttpResponse.error()
          : HttpResponse.json({ transaction: makeTransaction() })
      );
      const user = userEvent.setup();
      renderPage();

      await loaded();
      await user.type(screen.getByLabelText("Notes"), "n");
      await user.click(saveButton());
      await waitFor(() => expect(put.calls).toBe(1));
      await waitFor(() => expect(saveButton()).toBeEnabled());
      expect(screen.getByLabelText("Notes")).toHaveValue("n");

      fail = false;
      await user.click(saveButton());
      await waitFor(() => expect(put.calls).toBe(2));
    });
  });

  describe("tabs", () => {
    it("keeps unsaved edits across a tab switch", async () => {
      mockBaseline();
      const user = userEvent.setup();
      renderPage();

      await loaded();
      await user.type(screen.getByLabelText("Notes"), "hello");
      await user.click(screen.getByRole("tab", { name: "Sharing" }));
      await user.click(screen.getByRole("tab", { name: "Details" }));

      expect(screen.getByLabelText("Notes")).toHaveValue("hello");
    });

    it("shows the shared expense's participants with paid and response columns", async () => {
      mockBaseline({ transaction: sharedTransaction() });
      const user = userEvent.setup();
      renderPage();

      await loaded();
      await user.click(screen.getByRole("tab", { name: "Sharing" }));

      expect(screen.getByLabelText("Shared transaction title")).toHaveValue(
        "Dinner split"
      );
      expect(screen.getByText("@sam")).toBeInTheDocument();
      expect(screen.getByText("$10.00")).toBeInTheDocument();
      expect(screen.getByText("Accepted")).toBeInTheDocument();
      expect(screen.getByText("Proposed")).toBeInTheDocument();
    });

    it("offers to share an unshared transaction", async () => {
      mockBaseline();
      const user = userEvent.setup();
      renderPage();

      await loaded();
      await user.click(screen.getByRole("tab", { name: "Sharing" }));

      expect(
        screen.getByRole("checkbox", { name: "Shared transaction" })
      ).not.toBeChecked();
    });

    it("hides the Related tab when there are no related records", async () => {
      mockBaseline();
      renderPage();

      await loaded();
      expect(
        screen.queryByRole("tab", { name: /^Related/ })
      ).not.toBeInTheDocument();
    });

    it("lists the original expense in the Related transactions tab", async () => {
      mockBaseline({
        transaction: makeTransaction({
          relatedTransactions: [
            {
              id: "tx-2",
              description: "Original tx-2",
              amount: "10",
              currency: "USD",
              date: "2026-05-31T12:00:00.000Z",
              type: "expense",
              relation: "origin"
            }
          ]
        })
      });
      const user = userEvent.setup();
      renderPage();

      await loaded();
      expect(
        screen.queryByRole("tab", { name: "Related settlements" })
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole("tab", { name: "Related transactions" }));

      expect(
        screen.getByRole("link", { name: "Original tx-2" })
      ).toBeInTheDocument();
    });

    it("lists settlement requests in the Related settlements tab", async () => {
      mockBaseline({
        transaction: makeTransaction({
          relatedSettlements: [
            {
              id: "req-1",
              status: "pending",
              amount: "10",
              currency: "USD",
              createdAt: "2026-05-31T12:00:00.000Z",
              approvedAt: null,
              counterparty: { id: "b", username: "bob", nickname: null, displayName: null },
              participantId: "p-1",
              transaction: null
            }
          ]
        })
      });
      const user = userEvent.setup();
      renderPage();

      await loaded();
      expect(
        screen.queryByRole("tab", { name: "Related transactions" })
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole("tab", { name: "Related settlements" }));

      expect(screen.getByText("@bob")).toBeInTheDocument();
      expect(screen.getByText("Pending")).toBeInTheDocument();
    });
  });

  it("redirects the legacy /edit URL to the editable view", async () => {
    mockBaseline();
    renderPage("/transactions/tx-1/edit");

    await loaded();
    expect(
      screen.queryByRole("button", { name: "Edit" })
    ).not.toBeInTheDocument();
  });

  it("stacks the field grid in one column by default for narrow screens", async () => {
    mockBaseline();
    renderPage();

    await loaded();
    const grid = screen.getByLabelText("Name").closest(".grid");
    expect(grid).toHaveClass("grid-cols-1");
    expect(screen.getByLabelText("Name").className).toContain("text-base");
  });
});

describe("TransactionDetailPage (sharing an existing transaction)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const openSharing = async () => {
    const user = userEvent.setup();
    renderPage();
    await loaded();
    await user.click(screen.getByRole("tab", { name: "Sharing" }));
    return user;
  };
  const searchUser = () =>
    server.use(
      http.get(`${API_URL}/users/search`, () =>
        HttpResponse.json({
          users: [{ id: "user-9", username: "kim9", displayName: null }]
        })
      )
    );

  it("converts with other edits in one PUT carrying a manual and an app participant", async () => {
    mockBaseline();
    searchUser();
    const put = mockPut(() =>
      HttpResponse.json({ transaction: makeTransaction() })
    );
    const user = await openSharing();

    await user.click(
      screen.getByRole("checkbox", { name: "Shared transaction" })
    );
    await user.type(screen.getByLabelText("Find app user"), "kim");
    await user.click(
      await screen.findByRole("button", { name: "Add app user" })
    );
    await user.type(screen.getByLabelText("Manual participant"), "Pat");
    await user.click(screen.getByRole("button", { name: "Add" }));
    const shares = screen.getAllByLabelText("Share");
    await user.type(shares[0]!, "10");
    await user.type(shares[1]!, "5");
    await user.click(screen.getByRole("tab", { name: "Details" }));
    await user.type(screen.getByLabelText("Notes"), "n");
    await user.click(saveButton());

    await waitFor(() => expect(put.calls).toBe(1));
    expect(put.body).toEqual({
      notes: "n",
      sharedExpense: {
        enabled: true,
        participants: [
          { userId: "user-9", share: "10" },
          { manualName: "Pat", share: "5" }
        ]
      }
    });
  });

  it("blocks Save with a row error when shares exceed the amount", async () => {
    mockBaseline();
    const put = mockPut(() =>
      HttpResponse.json({ transaction: makeTransaction() })
    );
    const user = await openSharing();

    await user.click(
      screen.getByRole("checkbox", { name: "Shared transaction" })
    );
    await user.type(screen.getByLabelText("Manual participant"), "Pat");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await user.type(screen.getByLabelText("Share"), "100");
    await user.click(saveButton());

    expect(
      await screen.findByText("This share pushes the total over the amount")
    ).toBeInTheDocument();
    expect(put.calls).toBe(0);
  });

  it("edits a share and removes an unpaid participant, sending stored rows by id", async () => {
    mockBaseline({ transaction: sharedTransaction() });
    const put = mockPut(() =>
      HttpResponse.json({ transaction: sharedTransaction() })
    );
    const user = await openSharing();

    await user.clear(screen.getAllByLabelText("Share")[0]!);
    await user.type(screen.getAllByLabelText("Share")[0]!, "25");
    await user.click(screen.getAllByRole("button", { name: "Remove" })[1]!);
    await user.click(saveButton());

    await waitFor(() => expect(put.calls).toBe(1));
    expect(put.body).toEqual({
      sharedExpense: {
        enabled: true,
        title: "Dinner split",
        participants: [{ id: "p1", userId: "user-2", share: "25" }]
      }
    });
  });

  it("shows the server's refreshed acceptance after a save without a reload", async () => {
    mockBaseline({ transaction: sharedTransaction() });
    const refreshed = sharedTransaction();
    refreshed.sharedExpense!.participants[0] = {
      ...refreshed.sharedExpense!.participants[0]!,
      shareAmount: "25",
      acceptance: "proposed"
    };
    let saved = false;
    server.use(
      http.get(`${API_URL}/transactions/tx-1`, () =>
        HttpResponse.json({
          transaction: saved ? refreshed : sharedTransaction()
        })
      )
    );
    mockPut(() => {
      saved = true;
      return HttpResponse.json({ transaction: refreshed });
    });
    const user = await openSharing();
    expect(screen.getByText("Accepted")).toBeInTheDocument();

    await user.clear(screen.getAllByLabelText("Share")[0]!);
    await user.type(screen.getAllByLabelText("Share")[0]!, "25");
    await user.click(saveButton());

    await waitFor(() =>
      expect(screen.queryByText("Accepted")).not.toBeInTheDocument()
    );
    expect(screen.getAllByText("Proposed")).toHaveLength(2);
    expect(
      screen.queryByRole("button", { name: "Save" })
    ).not.toBeInTheDocument();
  });

  it("turns sharing off with enabled:false when nobody has paid", async () => {
    mockBaseline({
      transaction: sharedTransaction({
        participants: [
          {
            id: "p2",
            userId: "user-3",
            participantName: "@kim",
            currency: "USD",
            shareAmount: "10",
            paidAmount: "0",
            status: "pending",
            acceptance: "proposed"
          }
        ]
      })
    });
    const put = mockPut(() =>
      HttpResponse.json({ transaction: makeTransaction() })
    );
    const user = await openSharing();

    await user.click(
      screen.getByRole("checkbox", { name: "Shared transaction" })
    );
    await user.click(saveButton());

    await waitFor(() => expect(put.calls).toBe(1));
    expect(put.body).toEqual({ sharedExpense: { enabled: false } });
  });

  it("lists what a correction changes and saves it only after confirmation", async () => {
    mockBaseline({ transaction: sharedTransaction() });
    const put = mockPut(() =>
      put.calls === 1
        ? HttpResponse.json(
            {
              message: "Confirm it",
              code: "confirmation_required",
              confirm: "hash-1",
              consequences: [
                { participantId: "p1", participantName: "@kim", currency: "USD", from: "30", to: "10", paid: "0", acceptance: "accepted", pendingRequestIds: [] }
              ]
            },
            { status: 409 }
          )
        : HttpResponse.json({ transaction: sharedTransaction() })
    );
    const user = await openSharing();

    await user.clear(screen.getAllByLabelText("Share")[0]!);
    await user.type(screen.getAllByLabelText("Share")[0]!, "10");
    await user.click(saveButton());
    const dialog = await screen.findByRole("dialog", { name: "Save this correction?" });
    expect(dialog).toHaveTextContent("@kim");
    await user.click(screen.getByRole("button", { name: "Save correction" }));

    await waitFor(() => expect(put.calls).toBe(2));
    expect(put.body).toMatchObject({ confirm: "hash-1" });
  });

  it("keeps the draft and marks the offending row on a 400 guard error", async () => {
    mockBaseline({ transaction: sharedTransaction() });
    mockPut(() =>
      HttpResponse.json(
        {
          message: "@kim's share cannot be below what was paid",
          issues: {
            fieldErrors: {
              "sharedExpense.participants.1.share": [
                "@kim's share cannot be below what was paid"
              ]
            }
          }
        },
        { status: 400 }
      )
    );
    const user = await openSharing();

    await user.clear(screen.getAllByLabelText("Share")[1]!);
    await user.type(screen.getAllByLabelText("Share")[1]!, "5");
    await user.click(saveButton());

    expect(
      (await screen.findAllByText("@kim's share cannot be below what was paid"))
        .length
    ).toBeGreaterThan(0);
    expect(screen.getAllByLabelText("Share")[1]).toHaveValue(5);
    expect(screen.getAllByLabelText("Share")[1]).toBeInvalid();
    expect(screen.getAllByLabelText("Share")[0]).toBeValid();
  });

  it("keeps the draft and shows the message on a 409 duplicate conversion", async () => {
    mockBaseline();
    const put = mockPut(() =>
      HttpResponse.json(
        { message: "This transaction is already shared" },
        { status: 409 }
      )
    );
    const user = await openSharing();

    await user.click(
      screen.getByRole("checkbox", { name: "Shared transaction" })
    );
    await user.type(screen.getByLabelText("Manual participant"), "Pat");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await user.type(screen.getByLabelText("Share"), "5");
    await user.click(saveButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This transaction is already shared"
    );
    expect(put.calls).toBe(1);
    expect(screen.getByLabelText("Share")).toHaveValue(5);
    expect(saveButton()).toBeEnabled();
  });
});

describe("TransactionDetailPage (new draft)", () => {
  const originalTz = process.env.TZ;

  beforeEach(() => {
    process.env.TZ = "America/Mexico_City";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    process.env.TZ = originalTz;
  });

  async function openNew(entry = "/transactions/new") {
    mockBaseline({ groups: [makeGroup()] });
    renderPage(entry);
    await screen.findByLabelText("Name");
  }

  it("opens an empty draft with Save disabled and nothing created", async () => {
    const post = mockPost(() =>
      HttpResponse.json({ transaction: makeTransaction() })
    );
    await openNew();

    expect(
      screen.getByRole("heading", { name: "New transaction" })
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("");
    expect(saveButton()).toBeDisabled();
    expect(post.calls).toBe(0);
  });

  it("opens the Sharing tab with shared=1 and blocks an invalid shared draft", async () => {
    const post = mockPost(() => HttpResponse.json({ transaction: makeTransaction() }));
    const user = userEvent.setup();
    mockBaseline();
    renderPage("/transactions/new?shared=1&tab=sharing");
    expect(await screen.findByRole("checkbox", { name: "Shared transaction" })).toBeChecked();
    expect(screen.getByRole("tab", { name: "Sharing" })).toHaveAttribute("aria-selected", "true");
    await user.click(saveButton());
    expect(await screen.findByText("Add at least one participant to share this transaction")).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    expect(post.calls).toBe(0);
    await user.click(screen.getByRole("tab", { name: "Details" }));
    await user.type(screen.getByLabelText("Name"), "Dinner");
    await user.type(screen.getByLabelText("Amount"), "10");
    expect(saveButton()).toBeDisabled();
    await user.click(screen.getByRole("tab", { name: "Sharing" }));
    await user.type(screen.getByLabelText("Manual participant"), "Pat");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await user.type(screen.getByLabelText("Share"), "5");
    expect(saveButton()).toBeEnabled();
    expect(post.calls).toBe(0);
  });

  it("does not pull the user back when they left while the new transaction was saving", async () => {
    mockBaseline();
    let requests = 0;
    let release = () => {};
    server.use(
      http.post(`${API_URL}/transactions`, async () => {
        requests += 1;
        await new Promise<void>((resolve) => (release = resolve));
        return HttpResponse.json({ transaction: makeTransaction() }, { status: 200 });
      })
    );
    const user = userEvent.setup();
    renderPage("/transactions/new?description=Dinner&amount=10");
    await screen.findByLabelText("Name");
    await user.click(saveButton());
    await waitFor(() => expect(requests).toBe(1));
    await user.click(screen.getByRole("link", { name: "Leave the form" }));
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    release();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByText("Transactions list")).toBeInTheDocument();
  });

  it("preserves the origin after creating a transaction", async () => {
    mockBaseline();
    const post = mockPost(() => HttpResponse.json({ transaction: makeTransaction() }));
    const user = userEvent.setup();
    renderPage("/transactions/new?description=Dinner&amount=10", { from: "/debts" });
    await screen.findByLabelText("Name");
    await user.click(saveButton());
    await loaded();
    expect(post.calls).toBe(1);
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/debts");
  });

  it("defaults the date and time to now", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-06T03:07:00.000Z"));
    await openNew();

    expect(screen.getByLabelText("Date and time")).toHaveValue(
      "2026-11-05T21:07"
    );
  });

  it("prefills from whitelisted query params and ignores invalid ones", async () => {
    const post = mockPost(() =>
      HttpResponse.json({ transaction: makeTransaction() })
    );
    await openNew(
      "/transactions/new?type=expense&amount=25&description=Lunch&bogus=1&currency=USD&categoryId=cat-1"
    );

    expect(screen.getByLabelText("Name")).toHaveValue("Lunch");
    expect(screen.getByLabelText("Amount")).toHaveValue(25);
    expect(screen.getByLabelText("Category")).toHaveValue("cat-1");
    expect(post.calls).toBe(0);
  });

  it("ignores amount=abc and an unknown type", async () => {
    await openNew("/transactions/new?amount=abc&type=nope");

    expect(screen.getByLabelText("Amount")).toHaveValue(null);
    expect(screen.getByLabelText("Type")).toHaveValue("expense");
  });

  it("takes the currency from a prefilled account", async () => {
    await openNew("/transactions/new?accountId=acc-2");

    expect(screen.getByLabelText("Account")).toHaveValue("acc-2");
    expect(
      await screen.findByRole("combobox", { name: /currency/i })
    ).toHaveValue("EUR");
  });

  it("Cancel on a prefilled draft creates nothing", async () => {
    const post = mockPost(() =>
      HttpResponse.json({ transaction: makeTransaction() })
    );
    const user = userEvent.setup();
    await openNew("/transactions/new?description=Lunch");

    await user.type(screen.getByLabelText("Amount"), "5");
    await user.click(cancelButton());

    expect(screen.getByLabelText("Amount")).toHaveValue(null);
    expect(post.calls).toBe(0);
  });

  it("sends the entered local date and time as a UTC instant and lands on the new transaction", async () => {
    const post = mockPost(() =>
      HttpResponse.json({
        transaction: makeTransaction({ id: "tx-1", name: "Dinner" })
      })
    );
    const user = userEvent.setup();
    await openNew();
    server.use(
      http.get(`${API_URL}/transactions/tx-1`, () =>
        HttpResponse.json({ transaction: makeTransaction({ name: "Dinner" }) })
      )
    );

    await user.type(screen.getByLabelText("Name"), "Dinner");
    await user.type(screen.getByLabelText("Amount"), "10");
    setDate("2026-11-05T14:30");
    await user.click(saveButton());

    await waitFor(() => expect(post.calls).toBe(1));
    expect(post.body).toMatchObject({
      name: "Dinner",
      amount: "10",
      type: "expense",
      date: "2026-11-05T20:30:00.000Z"
    });
    expect(post.body).not.toHaveProperty("sharedExpense");
    expect(
      await screen.findByRole("heading", { name: "Dinner" })
    ).toBeInTheDocument();
  });

  it("blocks Save for a transfer with no From/To accounts", async () => {
    const post = mockPost(() =>
      HttpResponse.json({ transaction: makeTransaction() })
    );
    const user = userEvent.setup();
    await openNew();

    await user.type(screen.getByLabelText("Name"), "Move");
    await user.type(screen.getByLabelText("Amount"), "10");
    await user.selectOptions(screen.getByLabelText("Type"), "transfer");
    await user.click(saveButton());

    expect(
      await screen.findByText("To account is required for transfers")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    expect(post.calls).toBe(0);
  });

  it("selecting a group suggests an equal split excluding the current user", async () => {
    const user = userEvent.setup();
    await openNew();

    await user.type(screen.getByLabelText("Amount"), "100");
    await user.selectOptions(screen.getByLabelText("Group"), "group-1");
    await user.click(screen.getByRole("tab", { name: "Sharing" }));

    expect(await screen.findByText("Sam (@sam)")).toBeInTheDocument();
    expect(screen.queryByText("Jane (@jane)")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Share")).toHaveValue(50);
  });

  it("recalculates the group split when the amount changes afterward", async () => {
    const user = userEvent.setup();
    await openNew();

    await user.type(screen.getByLabelText("Amount"), "100");
    await user.selectOptions(screen.getByLabelText("Group"), "group-1");
    await user.type(screen.getByLabelText("Amount"), "0");
    await user.click(screen.getByRole("tab", { name: "Sharing" }));

    expect(await screen.findByLabelText("Share")).toHaveValue(500);
  });

  it("creates a shared transaction with one POST carrying the sharedExpense", async () => {
    const post = mockPost(() =>
      HttpResponse.json({
        transaction: makeTransaction({ id: "tx-1", name: "Dinner" })
      })
    );
    const user = userEvent.setup();
    await openNew();

    await user.type(screen.getByLabelText("Name"), "Dinner");
    await user.type(screen.getByLabelText("Amount"), "100");
    await user.selectOptions(screen.getByLabelText("Group"), "group-1");
    await user.click(screen.getByRole("tab", { name: "Sharing" }));
    await screen.findByText("Sam (@sam)");
    await user.click(saveButton());

    await waitFor(() => expect(post.calls).toBe(1));
    const shared = post.body?.sharedExpense as {
      title: string;
      participants: unknown[];
    };
    expect(shared.title).toBe("Dinner");
    expect(shared.participants).toEqual([
      {
        userId: "user-2",
        participantName: "Sam (@sam)",
        shareAmount: "50.00",
        paidAmount: "0",
        status: "pending"
      }
    ]);
  });

  it("keeps the draft and shows the error when create fails", async () => {
    const post = mockPost(() =>
      HttpResponse.json({ message: "Boom" }, { status: 500 })
    );
    const user = userEvent.setup();
    await openNew();

    await user.type(screen.getByLabelText("Name"), "Dinner");
    await user.type(screen.getByLabelText("Amount"), "10");
    await user.click(saveButton());

    expect(await screen.findByRole("alert")).toHaveTextContent("Boom");
    expect(post.calls).toBe(1);
    expect(screen.getByLabelText("Name")).toHaveValue("Dinner");
    expect(saveButton()).toBeEnabled();
  });

  it("blocks Save for a shared draft with no participants", async () => {
    const post = mockPost(() =>
      HttpResponse.json({ transaction: makeTransaction() })
    );
    const user = userEvent.setup();
    await openNew();

    await user.type(screen.getByLabelText("Name"), "Dinner");
    await user.type(screen.getByLabelText("Amount"), "10");
    await user.click(screen.getByRole("tab", { name: "Sharing" }));
    await user.click(
      screen.getByRole("checkbox", { name: "Shared transaction" })
    );
    await user.click(saveButton());

    expect(
      await screen.findByText(
        "Add at least one participant to share this transaction"
      )
    ).toBeInTheDocument();
    expect(post.calls).toBe(0);
  });

  it("omits the sharing controls for a transfer", async () => {
    const user = userEvent.setup();
    await openNew();

    await user.selectOptions(screen.getByLabelText("Type"), "transfer");
    await user.click(screen.getByRole("tab", { name: "Sharing" }));

    expect(
      screen.queryByRole("checkbox", { name: "Shared transaction" })
    ).not.toBeInTheDocument();
  });

  it("clears participants when a draft switches to transfer", async () => {
    const user = userEvent.setup();
    await openNew();

    await user.type(screen.getByLabelText("Amount"), "100");
    await user.selectOptions(screen.getByLabelText("Group"), "group-1");
    await user.selectOptions(screen.getByLabelText("Type"), "transfer");
    await user.selectOptions(screen.getByLabelText("Type"), "expense");
    await user.click(screen.getByRole("tab", { name: "Sharing" }));

    expect(
      screen.getByRole("checkbox", { name: "Shared transaction" })
    ).not.toBeChecked();
  });
});

describe("TransactionDetailPage (cross-currency)", () => {
  function mockRate(rate: number) {
    server.use(
      http.get(`${API_URL}/currencies/rate`, () =>
        HttpResponse.json({ from: "USD", to: "EUR", rate })
      )
    );
  }

  async function fillTransfer(user: ReturnType<typeof userEvent.setup>) {
    mockBaseline();
    renderPage("/transactions/new");
    await screen.findByLabelText("Name");
    await user.type(screen.getByLabelText("Name"), "Move");
    await user.type(screen.getByLabelText("Amount"), "100");
    await user.selectOptions(screen.getByLabelText("Type"), "transfer");
    await user.selectOptions(screen.getByLabelText("From account"), "acc-1");
    await user.selectOptions(screen.getByLabelText("To account"), "acc-2");
  }

  it("prefills the received amount from the rate and sends the user's override as a string", async () => {
    mockRate(0.92);
    const post = mockPost(() =>
      HttpResponse.json({ transaction: makeTransaction({ id: "tx-1" }) })
    );
    const user = userEvent.setup();
    await fillTransfer(user);

    const received = screen.getByLabelText("Amount received");
    await waitFor(() => expect(received).toHaveValue(92));
    await user.clear(received);
    await user.type(received, "90.5");
    await user.click(saveButton());

    await waitFor(() => expect(post.calls).toBe(1));
    expect(post.body).toMatchObject({
      type: "transfer",
      amount: "100",
      destinationAmount: "90.5"
    });
    expect(post.body).not.toHaveProperty("accountAmount");
  });

  it("blocks Save with an inline error for a received amount beyond the currency's decimals", async () => {
    mockRate(0.92);
    const post = mockPost(() =>
      HttpResponse.json({ transaction: makeTransaction() })
    );
    const user = userEvent.setup();
    await fillTransfer(user);

    const received = screen.getByLabelText("Amount received");
    await waitFor(() => expect(received).toHaveValue(92));
    await user.clear(received);
    await user.type(received, "90.123");
    await user.click(saveButton());

    expect(await screen.findByText(/at most 2 decimal places/)).toBeInTheDocument();
    expect(post.calls).toBe(0);
  });

  it("sends a fee with its currency", async () => {
    mockRate(0.92);
    const post = mockPost(() =>
      HttpResponse.json({ transaction: makeTransaction({ id: "tx-1" }) })
    );
    const user = userEvent.setup();
    await fillTransfer(user);
    await waitFor(() => expect(screen.getByLabelText("Amount received")).toHaveValue(92));
    await user.type(screen.getByLabelText("Fee (optional)"), "2");
    await user.click(saveButton());

    await waitFor(() => expect(post.calls).toBe(1));
    expect(post.body).toMatchObject({ feeAmount: "2", feeCurrency: "USD" });
  });

  it("hides the received-amount and fee fields when the currencies match", async () => {
    mockRate(0.92);
    const user = userEvent.setup();
    await fillTransfer(user);
    await waitFor(() => expect(screen.getByLabelText("Amount received")).toHaveValue(92));

    await user.selectOptions(screen.getByLabelText("To account"), "");
    expect(screen.queryByLabelText("Amount received")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Fee (optional)")).not.toBeInTheDocument();
  });

  it("shows the cross-currency record on a saved transfer", async () => {
    mockBaseline({
      transaction: makeTransaction({
        type: "transfer",
        amount: "100",
        executionCurrency: "USD",
        accountId: "acc-1",
        transferToAccountId: "acc-2",
        destinationAmount: "92",
        account: { id: "acc-1", name: "Checking", currency: "USD" } as Transaction["account"],
        transferToAccount: { id: "acc-2", name: "Savings", currency: "EUR" } as Transaction["transferToAccount"]
      })
    });
    renderPage();
    await loaded();

    expect(screen.getByRole("region", { name: "Cross-currency record" })).toBeInTheDocument();
    expect(screen.getByText("1 USD = 0.92 EUR")).toBeInTheDocument();
  });
});
