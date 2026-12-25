import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../../../../tests/mocks/server";
import { useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import type { ListSelection } from "../../../../types/common.types";
import type { Account } from "../../../../types/accounts.types";
import type { Category } from "../../../../types/categories.types";
import type { Debt, SettlementRequest } from "../../../../types/debts.types";
import { SettlementRequestsTab } from "../SettlementRequestsTab";

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: "acc-1",
    name: "Checking",
    type: "checking",
    currency: "USD",
    initialBalance: "0",
    isArchived: false,
    createdAt: "",
    updatedAt: "",
    ...overrides
  };
}

function makeRequest(
  overrides: Partial<SettlementRequest> = {}
): SettlementRequest {
  return {
    id: "sr-1",
    sharedExpenseParticipantId: "debt-1",
    debtorUserId: "user-2",
    creditorUserId: "user-1",
    amount: "50",
    status: "pending",
    debtor: {
      id: "user-2",
      username: "sam",
      nickname: null,
      displayName: "Sam"
    },
    sharedExpenseParticipant: {
      sharedExpense: { title: "Dinner split", transaction: { type: "expense" } }
    } as unknown as Debt,
    createdAt: "",
    updatedAt: "",
    ...overrides
  };
}

function makeSelection(selectedIds: string[] = []): ListSelection {
  return {
    count: selectedIds.length,
    allMatching: false,
    canSelectAllMatching: false,
    isSelected: (id) => selectedIds.includes(id),
    toggle: vi.fn(),
    setWindow: vi.fn(),
    selectAllMatching: vi.fn(),
    clear: vi.fn()
  };
}

function baseProps(
  overrides: Partial<Parameters<typeof SettlementRequestsTab>[0]> = {}
) {
  return {
    pendingFromMe: [],
    pendingForMe: [],
    visiblePendingFromMe: [],
    visiblePendingForMe: [],
    onPendingFromMeQueryChange: vi.fn(),
    onPendingForMeQueryChange: vi.fn(),
    approvalSelection: makeSelection(),
    accounts: [makeAccount()],
    isActing: false,
    approvalDraftFor: () => ({
      accountAmount: "",
      accountId: "",
      categoryId: "",
      expenseOffsetCategoryId: ""
    }),
    onApprovalDraftChange: vi.fn(),
    incomeCategoryOptionsFor: (): Category[] => [],
    expenseOffsetCategoryOptionsFor: (): Category[] => [],
    onApproveSettlement: vi.fn(),
    onRejectSettlement: vi.fn(),
    onSubmitBatchApproval: vi.fn(async () => {}),
    ...overrides
  };
}

describe("SettlementRequestsTab", () => {
  it("wraps its sub-tabs instead of scrolling them out of view on narrow screens", () => {
    renderWithProviders(<SettlementRequestsTab {...baseProps()} />);
    const strip = screen.getByRole("tablist", { name: "Settlement requests" });
    expect(strip).toHaveClass("flex-wrap");
    expect(strip).not.toHaveClass("overflow-x-auto");
  });

  it("shows loading and the error in the selected list only", () => {
    const { unmount } = renderWithProviders(
      <SettlementRequestsTab {...baseProps({ isLoading: true })} />
    );
    expect(screen.getAllByText("Loading...")).toHaveLength(1);
    unmount();
    renderWithProviders(
      <SettlementRequestsTab {...baseProps({ error: "Could not load debts." })} />
    );
    expect(screen.getAllByText("Could not load debts.")).toHaveLength(1);
  });

  it("shows each list's empty state in its own tab", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettlementRequestsTab {...baseProps()} />);
    expect(
      screen.getByText(
        "No outgoing requests. Request a settlement from an outstanding balance."
      )
    ).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Awaiting my approval" }));
    expect(screen.getByText("No requests to review.")).toBeInTheDocument();
  });

  it("shows 'No requests match your search.' for a non-empty-but-filtered-out list", () => {
    renderWithProviders(
      <SettlementRequestsTab
        {...baseProps({
          pendingFromMe: [makeRequest()],
          visiblePendingFromMe: []
        })}
      />
    );
    expect(
      screen.getByText("No requests match your search.")
    ).toBeInTheDocument();
  });

  it("renders outgoing requests as plain (non-selectable) cards", () => {
    renderWithProviders(
      <SettlementRequestsTab
        {...baseProps({
          pendingFromMe: [makeRequest()],
          visiblePendingFromMe: [makeRequest()]
        })}
      />
    );
    expect(screen.getByText("Dinner split")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("renders awaiting-approval requests with a selection checkbox with ApprovalActions", () => {
    renderWithProviders(
      <SettlementRequestsTab
        {...baseProps({
          pendingForMe: [makeRequest()],
          visiblePendingForMe: [makeRequest()]
        })}
      />,
      { route: "/?settlementSub=forMe" }
    );
    expect(
      screen.getByRole("checkbox", { name: "Select Dinner split" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Approve and create transactions" })
    ).toBeInTheDocument();
  });

  it("lists failed batch approvals while saying the others were approved", () => {
    renderWithProviders(
      <SettlementRequestsTab
        {...baseProps({
          pendingForMe: [makeRequest()],
          visiblePendingForMe: [makeRequest()],
          batchApprovalFailures: [
            {
              settlementRequestId: "sr-1",
              message: "The requester's source account is no longer available."
            }
          ]
        })}
      />,
      { route: "/?settlementSub=forMe" }
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "1 approval failed and stay pending; the others were approved."
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Dinner split: The requester's source account is no longer available."
    );
  });

  it("shows 'visible of total' for the selected list when a search filters rows", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <SettlementRequestsTab
        {...baseProps({
          pendingFromMe: [
            makeRequest({ id: "sr-1" }),
            makeRequest({ id: "sr-3" })
          ],
          visiblePendingFromMe: [makeRequest({ id: "sr-1" })],
          pendingForMe: [makeRequest({ id: "sr-2" })],
          visiblePendingForMe: [makeRequest({ id: "sr-2" })]
        })}
      />
    );
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Awaiting my approval/ }));
    expect(screen.getByText("1 record")).toBeInTheDocument();
  });

  it("toggles the approval selection when a card's checkbox is toggled", async () => {
    const user = userEvent.setup();
    const props = baseProps({
      pendingForMe: [makeRequest()],
      visiblePendingForMe: [makeRequest()]
    });
    renderWithProviders(<SettlementRequestsTab {...props} />, {
      route: "/?settlementSub=forMe"
    });

    await user.click(
      screen.getByRole("checkbox", { name: "Select Dinner split" })
    );

    expect(props.approvalSelection.toggle).toHaveBeenCalledWith("sr-1", [
      "sr-1"
    ]);
  });

  it("'Select page' and the batch-approval button wire to their callbacks", async () => {
    const user = userEvent.setup();
    const request = makeRequest();
    const props = baseProps({
      pendingForMe: [request],
      visiblePendingForMe: [request],
      approvalDraftFor: () => ({
        accountAmount: "",
        accountId: "acc-1",
        categoryId: "cat-1",
        expenseOffsetCategoryId: ""
      })
    });
    renderWithProviders(<SettlementRequestsTab {...props} />, {
      route: "/?settlementSub=forMe"
    });

    await user.click(screen.getByRole("button", { name: "Select page" }));
    expect(props.approvalSelection.setWindow).toHaveBeenCalledWith(
      ["sr-1"],
      true
    );

    await user.click(screen.getByRole("button", { name: "Settle all" }));
    expect(props.onSubmitBatchApproval).toHaveBeenCalledWith([request]);
  });

  it("labels the batch button 'Settle selected' once some approvals are selected", () => {
    const request = makeRequest();
    renderWithProviders(
      <SettlementRequestsTab
        {...baseProps({
          pendingForMe: [request],
          visiblePendingForMe: [request],
          approvalSelection: makeSelection(["sr-1"])
        })}
      />,
      { route: "/?settlementSub=forMe" }
    );
    expect(
      screen.getByRole("button", { name: "Settle selected" })
    ).toBeInTheDocument();
  });

  it("disables the batch button when not every batch request's draft is complete", () => {
    const request = makeRequest();
    renderWithProviders(
      <SettlementRequestsTab
        {...baseProps({
          pendingForMe: [request],
          visiblePendingForMe: [request],
          approvalDraftFor: () => ({
            accountAmount: "",
            accountId: "",
            categoryId: "",
            expenseOffsetCategoryId: ""
          })
        })}
      />,
      { route: "/?settlementSub=forMe" }
    );
    expect(screen.getByRole("button", { name: "Settle all" })).toBeDisabled();
  });

  it("calls onRejectSettlement from a card's Reject action", async () => {
    const user = userEvent.setup();
    const props = baseProps({
      pendingForMe: [makeRequest()],
      visiblePendingForMe: [makeRequest()]
    });
    renderWithProviders(<SettlementRequestsTab {...props} />, {
      route: "/?settlementSub=forMe"
    });

    await user.click(screen.getByRole("button", { name: "Reject" }));

    expect(props.onRejectSettlement).toHaveBeenCalledWith("sr-1");
  });

  describe("sub-tabs", () => {
    const fromMe = makeRequest({
      id: "sr-out",
      sharedExpenseParticipant: {
        sharedExpense: {
          title: "Outgoing dinner",
          transaction: { type: "expense" }
        }
      } as unknown as Debt
    });
    const forMe = makeRequest({
      id: "sr-in",
      sharedExpenseParticipant: {
        sharedExpense: {
          title: "Incoming lunch",
          transaction: { type: "expense" }
        }
      } as unknown as Debt
    });
    const lists = {
      pendingFromMe: [fromMe],
      visiblePendingFromMe: [fromMe],
      pendingForMe: [forMe],
      visiblePendingForMe: [forMe]
    };

    function LocationProbe() {
      return <span data-testid="search">{useLocation().search}</span>;
    }

    it("renders only the selected list, defaulting to Requests by me", () => {
      renderWithProviders(<SettlementRequestsTab {...baseProps(lists)} />);
      expect(screen.getByText("Outgoing dinner")).toBeInTheDocument();
      expect(screen.queryByText("Incoming lunch")).not.toBeInTheDocument();
      expect(
        screen.getByRole("tab", { name: /Requests by me/ })
      ).toHaveAttribute("aria-selected", "true");
    });

    it("switches tabs on click, updating settlementSub= and keeping other params", async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <>
          <SettlementRequestsTab {...baseProps(lists)} />
          <LocationProbe />
        </>,
        { route: "/?tab=settlementRequests" }
      );
      await user.click(
        screen.getByRole("tab", { name: /Awaiting my approval/ })
      );
      expect(screen.getByText("Incoming lunch")).toBeInTheDocument();
      expect(screen.queryByText("Outgoing dinner")).not.toBeInTheDocument();
      expect(screen.getByTestId("search")).toHaveTextContent(
        "?tab=settlementRequests&settlementSub=forMe"
      );
      await user.click(screen.getByRole("tab", { name: /Requests by me/ }));
      expect(screen.getByTestId("search")).toHaveTextContent(
        "?tab=settlementRequests&settlementSub=byMe"
      );
    });

    it("honors settlementSub= from the URL and ignores invalid values", () => {
      const { unmount } = renderWithProviders(
        <SettlementRequestsTab {...baseProps(lists)} />,
        {
          route: "/?settlementSub=forMe"
        }
      );
      expect(screen.getByText("Incoming lunch")).toBeInTheDocument();
      unmount();
      renderWithProviders(<SettlementRequestsTab {...baseProps(lists)} />, {
        route: "/?settlementSub=nope"
      });
      expect(screen.getByText("Outgoing dinner")).toBeInTheDocument();
    });

    it("opens the tab containing the highlighted settlement", () => {
      const { unmount } = renderWithProviders(
        <SettlementRequestsTab
          {...baseProps({ ...lists, highlightedSettlementId: "sr-in" })}
        />
      );
      expect(screen.getByText("Incoming lunch")).toBeInTheDocument();
      unmount();
      renderWithProviders(
        <SettlementRequestsTab
          {...baseProps({ ...lists, highlightedSettlementId: "sr-out" })}
        />
      );
      expect(screen.getByText("Outgoing dinner")).toBeInTheDocument();
    });

    it("shows a count badge per non-empty list", () => {
      renderWithProviders(
        <SettlementRequestsTab
          {...baseProps({
            ...lists,
            pendingForMe: [forMe, makeRequest({ id: "sr-in2" })]
          })}
        />
      );
      expect(
        screen.getByRole("tab", { name: "Requests by me1" })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("tab", { name: "Awaiting my approval2" })
      ).toBeInTheDocument();
    });

    it("omits badges for empty lists", () => {
      renderWithProviders(<SettlementRequestsTab {...baseProps()} />);
      expect(
        screen.getByRole("tab", { name: "Requests by me" })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("tab", { name: "Awaiting my approval" })
      ).toBeInTheDocument();
    });

    it("clears the hidden list's search filter when its tab remounts", async () => {
      const user = userEvent.setup();
      const props = baseProps(lists);
      renderWithProviders(<SettlementRequestsTab {...props} />);
      vi.mocked(props.onPendingForMeQueryChange).mockClear();
      await user.click(
        screen.getByRole("tab", { name: /Awaiting my approval/ })
      );
      expect(props.onPendingForMeQueryChange).toHaveBeenCalled();
    });

    it("filters through the search box of the selected list", async () => {
      const user = userEvent.setup();
      const props = baseProps(lists);
      renderWithProviders(<SettlementRequestsTab {...props} />);
      await user.type(
        screen.getByLabelText("Search requests by me"),
        "din{Enter}"
      );
      const lastQuery = vi
        .mocked(props.onPendingFromMeQueryChange)
        .mock.calls.at(-1)![0];
      expect(lastQuery.where).toBeDefined();
    });
  });
});

it("never renders reversal content", () => {
  renderWithProviders(<SettlementRequestsTab {...baseProps()} />);
  expect(screen.queryByText(/reversal/i)).not.toBeInTheDocument();
});

describe("SettlementRequestsTab withdrawal", () => {
  it("withdraws an outgoing request only after confirmation and keeps keyboard focus on the list", async () => {
    const user = userEvent.setup();
    const posted: string[] = [];
    server.use(
      http.post("http://localhost:4000/settlements/:id/withdraw", ({ params }) => {
        posted.push(String(params.id));
        return HttpResponse.json({ settlementRequest: makeRequest({ status: "withdrawn" }) });
      })
    );
    renderWithProviders(
      <SettlementRequestsTab {...baseProps({ pendingFromMe: [makeRequest()], visiblePendingFromMe: [makeRequest()] })} />
    );
    const trigger = screen.getByRole("button", { name: "Withdraw request for Dinner split" });
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(posted).toEqual([]);

    await user.click(trigger);
    // The real refetch drops the card while the dialog is open.
    trigger.remove();
    await user.click(screen.getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(posted).toEqual(["sr-1"]);
    expect(screen.getByRole("group", { name: "Requests by me" })).toHaveFocus();
  });

  it("keeps the dialog open with the server's message when the request was resolved meanwhile", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("http://localhost:4000/settlements/:id/withdraw", () =>
        HttpResponse.json({ message: "This settlement request was already resolved" }, { status: 409 })
      )
    );
    renderWithProviders(
      <SettlementRequestsTab {...baseProps({ pendingFromMe: [makeRequest()], visiblePendingFromMe: [makeRequest()] })} />
    );
    await user.click(screen.getByRole("button", { name: "Withdraw request for Dinner split" }));
    await user.click(screen.getByRole("button", { name: "Withdraw" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already resolved");
  });
});
