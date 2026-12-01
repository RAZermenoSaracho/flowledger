import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import type { Debt, SettlementRequest } from "../../../../types/debts.types";
import { DebtSettlementList } from "../DebtSettlementList";

const API_URL = "http://localhost:4000";

function request(overrides: Partial<SettlementRequest> = {}): SettlementRequest {
  return {
    id: "sr-1",
    sharedExpenseParticipantId: "debt-1",
    debtorUserId: "user-2",
    creditorUserId: "user-1",
    amount: "40",
    status: "approved",
    debtorAccountId: "acc-d",
    creditorAccountId: "acc-c",
    approvedAt: "2026-01-02T10:00:00.000Z",
    createdAt: "",
    updatedAt: "",
    ...overrides
  };
}

function debt(requests: SettlementRequest[]): Debt {
  return {
    id: "debt-1",
    currency: "USD",
    creditorUserId: "user-1",
    debtorUserId: "user-2",
    settlementRequests: requests
  } as unknown as Debt;
}

describe("DebtSettlementList", () => {
  it("shows nothing to the debtor or when there are no approved settlements", () => {
    const { container, rerender } = renderWithProviders(<DebtSettlementList debt={debt([request()])} viewerUserId="user-2" />);
    expect(container).toBeEmptyDOMElement();

    rerender(<DebtSettlementList debt={debt([request({ status: "pending" })])} viewerUserId="user-1" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows a rejected request as history with no actions to both debtor and creditor", () => {
    const rejected = request({ id: "rej", status: "rejected", approvedAt: null, updatedAt: "2026-02-03T10:00:00.000Z" });
    for (const viewer of ["user-2", "user-1"]) {
      const { unmount } = renderWithProviders(<DebtSettlementList debt={debt([rejected, request()])} viewerUserId={viewer} />);
      expect(screen.getByText("Rejected")).toBeInTheDocument();
      expect(screen.getByText(/Settlement request of/)).toHaveTextContent(/\$?40/);
      if (viewer === "user-2") expect(screen.queryByText(/Settlement of/)).toBeNull();
      unmount();
    }
  });

  it("tells the creditor a direct settlement created no transactions and changed no balance", () => {
    renderWithProviders(
      <DebtSettlementList
        debt={debt([request({ id: "direct", direct: true, debtorAccountId: null, creditorAccountId: null }), request({ id: "normal" })])}
        viewerUserId="user-1"
      />
    );
    const notes = screen.getAllByText(/Settled directly/);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveTextContent(/no transactions were created and no balance changed/);
    expect(notes[0]).toHaveTextContent(/Record the payment as a transaction in your own ledger/);
  });

  it("does not call an applied settlement direct just because its own transactions were deleted or ids are hidden", () => {
    renderWithProviders(
      <DebtSettlementList
        debt={debt([request({ direct: false, debtorAccountId: null, creditorAccountId: "acc-c", creditorTransactionId: null, creditorTransactionDeleted: true, applied: true })])}
        viewerUserId="user-1"
      />
    );
    expect(screen.queryByText(/Settled directly/)).not.toBeInTheDocument();
  });

  it("offers Delete on an applied settlement to the creditor and sends the delete after confirming", async () => {
    let deleted = false;
    server.use(
      http.delete(`${API_URL}/settlements/sr-1`, () => {
        deleted = true;
        return HttpResponse.json({ debt: {} });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<DebtSettlementList debt={debt([request()])} viewerUserId="user-1" />);

    await user.click(screen.getByRole("button", { name: "Delete settlement" }));
    expect(screen.getByRole("dialog", { name: "Delete settlement?" })).toBeInTheDocument();
    expect(screen.getByText(/transactions and the debtor's transactions are not changed/)).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Delete settlement" }).at(-1)!);

    await waitFor(() => expect(deleted).toBe(true));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("offers Delete on a direct settlement row with no accounts", () => {
    renderWithProviders(
      <DebtSettlementList debt={debt([request({ debtorAccountId: null, creditorAccountId: null })])} viewerUserId="user-1" />
    );
    expect(screen.getByRole("button", { name: "Delete settlement" })).toBeInTheDocument();
  });

  it("keeps a legacy never-applied row visible as history without a Delete action", () => {
    renderWithProviders(<DebtSettlementList debt={debt([request({ creditorAccountId: null })])} viewerUserId="user-1" />);
    expect(screen.getByText(/Never applied \(history only\)/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete settlement" })).not.toBeInTheDocument();
  });

  it("renders an approved row with null ids and no deleted flag without a register-payment prompt", () => {
    renderWithProviders(
      <DebtSettlementList
        debt={debt([request({ debtorAccountId: null, creditorAccountId: null, debtorTransactionId: null, creditorTransactionId: null })])}
        viewerUserId="user-1"
      />
    );
    expect(screen.queryByText(/Linked transaction deleted/)).not.toBeInTheDocument();
    expect(screen.queryByText(/register/i)).not.toBeInTheDocument();
  });

  it("shows the server error when the delete is refused", async () => {
    server.use(http.delete(`${API_URL}/settlements/sr-1`, () => HttpResponse.json({ message: "This settlement was never applied" }, { status: 409 })));
    const user = userEvent.setup();
    renderWithProviders(<DebtSettlementList debt={debt([request()])} viewerUserId="user-1" />);

    await user.click(screen.getByRole("button", { name: "Delete settlement" }));
    await user.click(screen.getAllByRole("button", { name: "Delete settlement" }).at(-1)!);

    expect(await screen.findByRole("alert")).toHaveTextContent("never applied");
  });
});
