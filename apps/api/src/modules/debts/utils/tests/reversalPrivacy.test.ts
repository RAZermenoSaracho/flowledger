import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { projectReversalForViewer } from "../reversalPrivacy.js";

const user = (id: string) => ({ id, name: id, nickname: null, username: id, identityVisibility: "username_only" as const });
const row = {
  id: "r1",
  settlementRequestId: "s1",
  openSlot: null,
  status: "approved" as const,
  requestedByUserId: "debtor",
  counterpartyUserId: "creditor",
  requesterIsDebtor: true,
  debtorRemovesTransaction: true,
  creditorRemovesTransaction: false,
  debtorConsentTxUpdatedAt: null,
  creditorConsentTxUpdatedAt: null,
  debtorOutcome: "removed" as const,
  creditorOutcome: "kept" as const,
  debtorKeepReason: null,
  creditorKeepReason: "not_consented" as const,
  removedDebtorTransactionId: "dt",
  removedCreditorTransactionId: null,
  amount: new Prisma.Decimal("40"),
  currency: "USD",
  sharedExpenseId: "se1",
  sharedExpenseTitle: "Dinner",
  createdAt: new Date(),
  resolvedAt: new Date(),
  resolvedByUserId: "creditor",
  requestedBy: user("debtor"),
  counterparty: user("creditor")
};

describe("projectReversalForViewer", () => {
  it("shows the debtor only the debtor side", () => {
    const view = projectReversalForViewer(row as never, "debtor");
    expect(view).toMatchObject({ myRole: "debtor", iRequested: true, ownRemovesTransaction: true, ownOutcome: "removed", ownKeepReason: null, ownRemovedTransactionId: "dt" });
    for (const key of ["debtorOutcome", "creditorOutcome", "creditorKeepReason", "removedCreditorTransactionId", "creditorRemovesTransaction", "openSlot"]) {
      expect(view).not.toHaveProperty(key);
    }
  });

  it("shows the creditor only the creditor side", () => {
    const view = projectReversalForViewer(row as never, "creditor");
    expect(view).toMatchObject({ myRole: "creditor", iRequested: false, ownRemovesTransaction: false, ownOutcome: "kept", ownKeepReason: "not_consented", ownRemovedTransactionId: null });
  });

  it("resolves the side from the requester flag when the creditor requested", () => {
    const view = projectReversalForViewer({ ...row, requesterIsDebtor: false, requestedByUserId: "creditor", counterpartyUserId: "debtor" } as never, "creditor");
    expect(view).toMatchObject({ myRole: "creditor", iRequested: true, ownOutcome: "kept" });
  });

  it("shows the requester's consent to the approver of an open attempt only", () => {
    const open = { ...row, status: "requested" as const };
    expect(projectReversalForViewer(open as never, "creditor").requesterRemovesTransaction).toBe(true);
    expect(projectReversalForViewer(open as never, "debtor").requesterRemovesTransaction).toBeNull();
    expect(projectReversalForViewer(row as never, "creditor").requesterRemovesTransaction).toBeNull();
  });
});
