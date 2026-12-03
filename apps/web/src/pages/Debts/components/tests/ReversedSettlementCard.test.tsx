import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import type { Debt } from "../../../../types/debts.types";
import { ReversedSettlementCard } from "../ReversedSettlementCard";
import { reversal, settlement } from "./reversalFixtures";

const person = { id: "creditor", username: "sam", nickname: null, displayName: "Sam" };
const debt = {
  id: "debt",
  currency: "USD",
  shareAmount: "100",
  paidAmount: "0",
  outstandingAmount: "40",
  creditorUserId: "creditor",
  debtorUserId: "debtor",
  userId: "debtor",
  sharedExpense: { title: "Dinner", ownerUserId: "creditor", owner: person },
  user: { ...person, id: "debtor", username: "ana", displayName: "Ana" },
  settlementRequests: [
    settlement({
      id: "sr-r",
      status: "reversed",
      approvedAt: "2026-01-01T12:00:00Z",
      reversals: [reversal({ id: "att-1", status: "approved", resolvedAt: "2026-01-03T12:00:00Z" })]
    }),
    settlement({ id: "sr-ok", status: "approved" })
  ]
} as unknown as Debt;

describe("ReversedSettlementCard", () => {
  it("says the debt is outstanding again, links to it and lists only reversed settlements", () => {
    renderWithProviders(
      <ReversedSettlementCard debt={debt} viewerUserId="debtor" highlightedSettlementId="sr-r" />
    );
    expect(screen.getByText("Outstanding again")).toBeInTheDocument();
    expect(screen.getByText("$40.00")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View debt" })).toHaveAttribute(
      "href",
      expect.stringContaining("/debts/balances/")
    );
    expect(screen.getByText("Reversed")).toBeInTheDocument();
    expect(screen.getByText(/Approved by Sam.*on/)).toBeInTheDocument();
    expect(document.getElementById("settlement-sr-r")).toHaveClass("border-pine");
    expect(document.getElementById("settlement-sr-ok")).toBeNull();
  });
});
