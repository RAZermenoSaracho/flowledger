import { reversal, settlement, ownTransaction } from "../components/tests/reversalFixtures";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../../tests/utils/renderWithProviders";
import { server } from "../../../tests/mocks/server";
import type { Debt, DebtsResponse, SettlementRequest } from "../../../types/debts.types";
import { DebtsPage } from "../DebtsPage";

const API_URL = "http://localhost:4000";

const authedUser = {
  id: "user-1",
  name: "Jane",
  email: "jane@example.com",
  planType: "free" as const,
  mobileSidebarSide: "left" as const,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z"
};

function makeDebt(overrides: Partial<Debt> = {}): Debt {
  return {
    id: "debt-1",
    userId: "user-2",
    participantName: "Friend",
    currency: "USD",
    shareAmount: "100",
    paidAmount: "40",
    status: "partial",
    sharedExpenseId: "se-1",
    debtorUserId: "user-2",
    creditorUserId: "user-1",
    outstandingAmount: "60",
    pendingSettlementAmount: "0",
    sharedExpense: {
      id: "se-1",
      transactionId: "tx-1",
      ownerUserId: "user-1",
      title: "Dinner split",
      totalAmount: "100",
      status: "open",
      owner: { id: "user-1", username: "jane", nickname: null, displayName: "Jane" },
      user: { id: "user-2", username: "sam", nickname: null, displayName: "Sam" },
      participants: [],
      createdAt: "",
      updatedAt: ""
    } as Debt["sharedExpense"],
    user: { id: "user-2", username: "sam", nickname: null, displayName: "Sam" },
    settlementRequests: [],
    ...overrides
  };
}

function makeDebtsResponse(overrides: Partial<DebtsResponse> = {}): DebtsResponse {
  return {
    iOwe: [],
    owedToMe: [makeDebt()],
    balances: [
      {
        key: "user-2",
        person: { id: "user-2", username: "sam", nickname: null, displayName: "Sam" },
        fallbackName: "Sam",
        theyOweMe: [makeDebt()],
        iOweThem: [],
        theyOweMeTotal: 60,
        iOweThemTotal: 0,
        netBalance: 60
      }
    ],
    pendingSettlementRequests: [],
    approvedSettlementRequests: [],
    settledDebts: [],
    reversalRequests: [],
    ...overrides
  };
}

function mockBaseline(debts: DebtsResponse = makeDebtsResponse()) {
  server.use(
    http.post(`${API_URL}/auth/refresh`, () =>
      HttpResponse.json({ token: "tok", user: authedUser })
    ),
    http.get(`${API_URL}/debts`, () => HttpResponse.json(debts)),
    http.get(`${API_URL}/accounts`, () => HttpResponse.json({ accounts: [] })),
    http.get(`${API_URL}/categories`, () => HttpResponse.json({ categories: [] })),
    http.get(`${API_URL}/groups`, () => HttpResponse.json({ groups: [] })),
    http.get(`${API_URL}/shared-expenses`, () => HttpResponse.json({ sharedExpenses: [] })),
    http.get(`${API_URL}/transactions`, () => HttpResponse.json({ data: [], meta: {} }))
  );
}

describe("DebtsPage", () => {
  it("defaults to the Outstanding Balances tab", async () => {
    mockBaseline();
    renderWithProviders(<DebtsPage />, { withAuth: true });

    await waitFor(() => expect(screen.getByText("Sam (@sam)")).toBeInTheDocument());
    expect(screen.getByRole("tab", { name: "Outstanding Balances" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
  });

  it("orders the tabs by the settlement lifecycle", async () => {
    mockBaseline();
    renderWithProviders(<DebtsPage />, { withAuth: true });

    await waitFor(() => expect(screen.getByText("Sam (@sam)")).toBeInTheDocument());
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent?.replace(/\d+$/, ""))).toEqual([
      "Share Invitations",
      "Outstanding Balances",
      "Settlement Requests",
      "Reversal Requests",
      "Settled History",
      "Shared Expenses"
    ]);
  });

  it("renders a mobile-hidden tablist and writes ?tab= on selection", async () => {
    mockBaseline();
    const user = userEvent.setup();
    function SearchProbe() {
      return <span data-testid="search">{useLocation().search}</span>;
    }
    renderWithProviders(
      <>
        <DebtsPage />
        <SearchProbe />
      </>,
      { withAuth: true, route: "/debts" }
    );

    await waitFor(() => expect(screen.getByText("Sam (@sam)")).toBeInTheDocument());
    expect(screen.getByRole("tablist")).toHaveClass("hidden");
    await user.click(screen.getByRole("tab", { name: "Settled History" }));
    expect(screen.getByTestId("search")).toHaveTextContent("tab=settled");
  });

  it("shows a loading indicator, then debts once loaded", async () => {
    mockBaseline();
    renderWithProviders(<DebtsPage />, { withAuth: true });

    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(screen.queryByText("Loading debts...")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Loading...")).not.toBeInTheDocument());
  });

  it("shows an error message when the debts query fails", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "tok", user: authedUser })
      ),
      http.get(`${API_URL}/debts`, () => new HttpResponse(null, { status: 500 })),
      http.get(`${API_URL}/accounts`, () => HttpResponse.json({ accounts: [] })),
      http.get(`${API_URL}/categories`, () => HttpResponse.json({ categories: [] })),
      http.get(`${API_URL}/groups`, () => HttpResponse.json({ groups: [] }))
    );
    renderWithProviders(<DebtsPage />, { withAuth: true });

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Could not load debts."));
  });

  it("lists proposed shares on the Share Invitations tab and flags an unknown invitation id", async () => {
    const proposed = makeDebt({
      id: "p9",
      userId: "user-1",
      acceptance: "proposed",
      sharedExpenseId: "se-9",
      sharedExpense: { ...makeDebt().sharedExpense, id: "se-9", title: "Trip" }
    });
    mockBaseline(makeDebtsResponse({ awaitingAcceptance: [proposed] }));
    renderWithProviders(<DebtsPage />, { withAuth: true, route: "/debts?tab=awaiting&sharedExpenseId=nope" });

    expect(await screen.findByRole("button", { name: "Reject and block" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^Share Invitations/ })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("Invitation not found.")).toBeInTheDocument();
  });

  it("switches to the Settlement Requests tab", async () => {
    mockBaseline();
    const user = userEvent.setup();
    renderWithProviders(<DebtsPage />, { withAuth: true });

    await waitFor(() => expect(screen.getByText("Sam (@sam)")).toBeInTheDocument());
    await user.click(screen.getByRole("tab", { name: "Settlement Requests" }));

    expect(screen.getByRole("heading", { name: "Requests by me" })).toBeInTheDocument();
  });

  it("switches to the Settled History tab", async () => {
    mockBaseline();
    const user = userEvent.setup();
    renderWithProviders(<DebtsPage />, { withAuth: true });

    await waitFor(() => expect(screen.getByText("Sam (@sam)")).toBeInTheDocument());
    await user.click(screen.getByRole("tab", { name: "Settled History" }));

    expect(screen.getByText("Settled history")).toBeInTheDocument();
  });

  it("switches to the Shared Expenses tab, embedding SharedExpensesPage", async () => {
    mockBaseline();
    const user = userEvent.setup();
    renderWithProviders(<DebtsPage />, { withAuth: true });

    await waitFor(() => expect(screen.getByText("Sam (@sam)")).toBeInTheDocument());
    await user.click(screen.getByRole("tab", { name: "Shared Expenses" }));

    expect(screen.getByRole("heading", { name: "Shared expenses" })).toBeInTheDocument();
  });

  it("auto-selects the Pending tab when ?settlementId= is present", async () => {
    const request: SettlementRequest = {
      id: "sr-1",
      sharedExpenseParticipantId: "debt-1",
      debtorUserId: "user-2",
      creditorUserId: "user-1",
      amount: "50",
      status: "pending",
      sharedExpenseParticipant: makeDebt(),
      createdAt: "",
      updatedAt: ""
    };
    mockBaseline(makeDebtsResponse({ pendingSettlementRequests: [request] }));
    renderWithProviders(<DebtsPage />, {
      withAuth: true,
      route: "/debts?settlementId=sr-1"
    });

    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "Settlement Requests" })).toHaveAttribute(
        "aria-selected",
        "true"
      )
    );
  });

  it("redirects to the counterparty's detail page when ?debtId= matches an open debt", async () => {
    mockBaseline();
    renderWithProviders(
      <Routes>
        <Route path="/debts" element={<DebtsPage />} />
        <Route
          path="/debts/balances/:personKey"
          element={<p>Redirected to person detail</p>}
        />
      </Routes>,
      { withAuth: true, route: "/debts?debtId=debt-1" }
    );

    await waitFor(() =>
      expect(screen.getByText("Redirected to person detail")).toBeInTheDocument()
    );
  });

  it("auto-selects the Settled tab when ?debtId= matches a settled debt", async () => {
    const settled = makeDebt({ id: "debt-settled", outstandingAmount: "0" });
    mockBaseline(makeDebtsResponse({ settledDebts: [settled] }));
    renderWithProviders(<DebtsPage />, {
      withAuth: true,
      route: "/debts?debtId=debt-settled"
    });

    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "Settled History" })).toHaveAttribute(
        "aria-selected",
        "true"
      )
    );
  });

  it("tolerates a notification that points at a deleted expense or debt", async () => {
    mockBaseline();
    renderWithProviders(<DebtsPage />, {
      withAuth: true,
      route: "/debts?sharedExpenseId=gone&debtId=gone"
    });

    await waitFor(() => expect(screen.getByText("Sam (@sam)")).toBeInTheDocument());
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
  });

  it("shows the unavailable notice, linking to the notification, when the requested debt is absent from the data", async () => {
    mockBaseline();
    renderWithProviders(<DebtsPage />, {
      withAuth: true,
      route: "/debts?debtId=gone&notificationId=n1"
    });

    await waitFor(() => expect(screen.getByText(/no longer available/)).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Go to notifications" })).toHaveAttribute(
      "href",
      "/notifications?notificationId=n1"
    );
  });

  it("shows the unavailable notice for a deleted share invitation", async () => {
    mockBaseline(makeDebtsResponse({ awaitingAcceptance: [makeDebt({ id: "debt-inv", sharedExpenseId: "se-inv" })] }));
    renderWithProviders(<DebtsPage />, {
      withAuth: true,
      route: "/debts?tab=awaiting&sharedExpenseId=se-gone&notificationId=n1"
    });

    await waitFor(() => expect(screen.getByText(/no longer available/)).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Go to notifications" })).toHaveAttribute(
      "href",
      "/notifications?notificationId=n1"
    );
  });

  it("shows no notice for a share invitation that exists", async () => {
    mockBaseline(makeDebtsResponse({ awaitingAcceptance: [makeDebt({ id: "debt-inv", sharedExpenseId: "se-inv" })] }));
    renderWithProviders(<DebtsPage />, {
      withAuth: true,
      route: "/debts?tab=awaiting&sharedExpenseId=se-inv"
    });

    await waitFor(() => expect(screen.getByRole("tab", { name: /Share Invitations/ })).toHaveAttribute("aria-selected", "true"));
    await waitFor(() => expect(screen.getByText(/Dinner split/)).toBeInTheDocument());
    expect(screen.queryByText(/no longer available/)).not.toBeInTheDocument();
  });

  it("says what happened when a settlement-request notification outlives its request", async () => {
    mockBaseline(
      makeDebtsResponse({
        owedToMe: [
          makeDebt({
            settlementRequests: [
              {
                id: "sr-1",
                sharedExpenseParticipantId: "debt-1",
                debtorUserId: "user-2",
                creditorUserId: "user-1",
                amount: "50",
                status: "withdrawn",
                createdAt: "",
                updatedAt: "2024-01-01T00:00:00.000Z"
              }
            ]
          })
        ]
      })
    );
    renderWithProviders(<DebtsPage />, {
      withAuth: true,
      route: "/debts?tab=settlementRequests&settlementSub=forMe&settlementId=sr-1"
    });

    expect(await screen.findByText(/is no longer pending\. Status: Withdrawn/)).toBeInTheDocument();
  });

  it("shows no notice when the requested settlement exists but its tab is not the visible one", async () => {
    const request: SettlementRequest = {
      id: "sr-1",
      sharedExpenseParticipantId: "debt-1",
      debtorUserId: "user-2",
      creditorUserId: "user-1",
      amount: "50",
      status: "pending",
      sharedExpenseParticipant: makeDebt(),
      createdAt: "",
      updatedAt: ""
    };
    mockBaseline(makeDebtsResponse({ pendingSettlementRequests: [request] }));
    renderWithProviders(<DebtsPage />, {
      withAuth: true,
      route: "/debts?tab=balances&settlementId=sr-1"
    });

    await waitFor(() => expect(screen.getByText("Sam (@sam)")).toBeInTheDocument());
    expect(screen.queryByText(/no longer available/)).not.toBeInTheDocument();
  });
});

function SearchProbe() {
  return <span data-testid="search">{useLocation().search}</span>;
}

function mockReversalFlow() {
  let resolved = false;
  let body: unknown;
  mockBaseline();
  server.use(
    http.get(`${API_URL}/debts`, () =>
      HttpResponse.json(
        makeDebtsResponse({
          reversalRequests: resolved ? [] : [reversal()],
          approvedSettlementRequests: [settlement()]
        })
      )
    ),
    http.get(`${API_URL}/transactions/tx-own`, () =>
      HttpResponse.json({ transaction: ownTransaction })
    ),
    http.post(
      `${API_URL}/settlement-reversals/rev-1/approve`,
      async ({ request }) => {
        body = await request.json();
        resolved = true;
        return HttpResponse.json({
          reversal: { settlementRequestId: "sr-1" },
          debt: {},
          message: "Your transaction was removed."
        });
      }
    )
  );
  return () => body;
}

it("keeps the approval banner with a Settled History link after the card disappears and across tab switches", async () => {
  const getBody = mockReversalFlow();
  renderWithProviders(
    <>
      <DebtsPage />
      <SearchProbe />
    </>,
    { withAuth: true, route: "/debts?tab=reversalRequests" }
  );
  await userEvent.click(
    await screen.findByRole("checkbox", {
      name: "Also remove my transaction (the one created by this settlement)"
    })
  );
  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  await waitFor(() =>
    expect(getBody()).toEqual({
      removeMyTransaction: true,
      ownTransactionUpdatedAt: ownTransaction.updatedAt
    })
  );
  await waitFor(() =>
    expect(screen.queryByText("Dinner")).not.toBeInTheDocument()
  );
  const banner = screen.getByText("Your transaction was removed.").closest("[role]");
  expect(banner).toHaveAttribute("role", "status");
  expect(
    screen.getByRole("link", { name: /Settled History/ })
  ).toHaveAttribute("href", "/debts?tab=settled&settlementId=sr-1");
  await userEvent.click(screen.getByRole("tab", { name: /Outstanding Balances/ }));
  expect(screen.getByText("Your transaction was removed.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByText("Your transaction was removed.")).not.toBeInTheDocument();
});

it("redirects the legacy pending tab to Settlement Requests with its sub-tab", async () => {
  mockBaseline();
  renderWithProviders(
    <>
      <DebtsPage />
      <SearchProbe />
    </>,
    { withAuth: true, route: "/debts?tab=pending&pending=forMe" }
  );
  await waitFor(() =>
    expect(screen.getByTestId("search")).toHaveTextContent(
      "?tab=settlementRequests&settlementSub=forMe"
    )
  );
});

it("redirects a legacy pending link carrying a reversal id to Reversal Requests", async () => {
  mockBaseline();
  renderWithProviders(
    <>
      <DebtsPage />
      <SearchProbe />
    </>,
    { withAuth: true, route: "/debts?tab=pending&reversalId=rev-1" }
  );
  await waitFor(() =>
    expect(screen.getByTestId("search")).toHaveTextContent("tab=reversalRequests")
  );
});

it("shows each request tab's own count badge and keeps reversal content out of Settlement Requests", async () => {
  mockBaseline();
  server.use(
    http.get(`${API_URL}/debts`, () =>
      HttpResponse.json(makeDebtsResponse({ reversalRequests: [reversal()] }))
    )
  );
  renderWithProviders(<DebtsPage />, {
    withAuth: true,
    route: "/debts?tab=settlementRequests"
  });
  expect(
    await screen.findByRole("tab", { name: /^Reversal Requests\s*1$/ })
  ).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: /^Settlement Requests$/ })).toBeInTheDocument();
  expect(screen.queryByText("Dinner")).not.toBeInTheDocument();
});

it("lists reversed settlements in Settled History and highlights the deep-linked one", async () => {
  mockBaseline();
  const reversedRequest = settlement({ status: "reversed", reversals: [] });
  server.use(
    http.get(`${API_URL}/debts`, () =>
      HttpResponse.json(
        makeDebtsResponse({
          reversedSettlementDebts: [makeDebt({ settlementRequests: [reversedRequest] })]
        })
      )
    )
  );
  renderWithProviders(<DebtsPage />, {
    withAuth: true,
    route: "/debts?tab=settled&settlementId=sr-1"
  });
  expect(await screen.findByText("Reversed settlements")).toBeInTheDocument();
  expect(screen.getByText(/Outstanding again/)).toBeInTheDocument();
  expect(screen.getByText("Reversed")).toBeInTheDocument();
  expect(document.getElementById("settlement-sr-1")).toHaveClass("border-pine");
});
