import { describe, expect, it } from "vitest";
import { routes } from "../../../constants/routes";
import { mobileExpandableNav } from "../navigation";

describe("mobileExpandableNav Debts sub-pages", () => {
  it("lists the lifecycle tabs in order, keeping the original tab ids and the balances default", () => {
    const debts = mobileExpandableNav[routes.debts]!;
    expect(debts.defaultTab).toBe("balances");
    expect(debts.subPages.map((page) => [page.tab, page.label])).toEqual([
      ["awaiting", "Share Invitations"],
      ["balances", "Outstanding Balances"],
      ["settlementRequests", "Settlement Requests"],
      ["reversalRequests", "Reversal Requests"],
      ["settled", "Settled History"],
      ["sharedExpenses", "Shared Expenses"]
    ]);
  });
});
