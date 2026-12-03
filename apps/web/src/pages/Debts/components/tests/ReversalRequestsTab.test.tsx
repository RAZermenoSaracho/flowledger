import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { ReversalRequestsTab } from "../ReversalRequestsTab";
import { reversal, settlement } from "./reversalFixtures";

const mine = reversal({ id: "rev-mine", iRequested: true, sharedExpenseTitle: "Mine" });
const theirs = reversal({ id: "rev-theirs", sharedExpenseTitle: "Theirs" });

function renderTab(
  props: Partial<Parameters<typeof ReversalRequestsTab>[0]> = {},
  route = "/debts?tab=reversalRequests"
) {
  return renderWithProviders(
    <ReversalRequestsTab
      reversals={[mine, theirs]}
      settlements={[settlement()]}
      onFeedback={vi.fn()}
      {...props}
    />,
    { route }
  );
}

describe("ReversalRequestsTab", () => {
  it("opens the approvals sub-tab when something awaits the viewer and lists only reversals", () => {
    renderTab();
    expect(screen.getByText("Theirs")).toBeInTheDocument();
    expect(screen.queryByText("Mine")).not.toBeInTheDocument();
    expect(screen.queryByText(/Settle all/)).not.toBeInTheDocument();
  });

  it("honors reversalSub and switches sub-tabs, keeping other params", async () => {
    renderTab({}, "/debts?tab=reversalRequests&reversalSub=byMe");
    expect(screen.getByText("Mine")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("tab", { name: /Awaiting my approval/ })
    );
    expect(screen.getByText("Theirs")).toBeInTheDocument();
  });

  it("opens the sub-tab holding the highlighted reversal", () => {
    renderTab({ highlightedReversalId: "rev-mine" });
    expect(screen.getByText("Mine")).toBeInTheDocument();
  });

  it("shows a count badge per sub-tab", () => {
    renderTab();
    expect(screen.getByRole("tab", { name: /Requests by me.*1/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Awaiting my approval.*1/ })).toBeInTheDocument();
  });

  it.each([
    ["byMe", /No outgoing reversal requests/],
    ["forMe", /No reversal requests to review/]
  ])("shows the empty state of %s", (sub, text) => {
    renderTab({ reversals: [] }, `/debts?tab=reversalRequests&reversalSub=${sub}`);
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
