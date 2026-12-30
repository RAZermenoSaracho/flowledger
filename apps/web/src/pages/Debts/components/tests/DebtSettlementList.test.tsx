import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { DebtSettlementList } from "../DebtSettlementList";
import { debt, settlement, reversal } from "./reversalFixtures";

const API = "http://localhost:4000";

describe("DebtSettlementList", () => {
  it("labels a withdrawn request and offers no reversal", () => {
    renderWithProviders(<DebtSettlementList viewerUserId="debtor" debt={debt([settlement({ status: "withdrawn" })])} />);
    expect(screen.getByText("Withdrawn")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Request reversal/ })).not.toBeInTheDocument();
  });

  it.each(["debtor", "creditor"])(
    "shows resolved rows with Hide to %s",
    (viewer) => {
      renderWithProviders(
        <DebtSettlementList
          viewerUserId={viewer}
          debt={debt([
            settlement(),
            settlement({ id: "rejected", status: "rejected" }),
            settlement({ id: "reversed", status: "reversed" })
          ])}
        />
      );
      expect(screen.getAllByRole("button", { name: /^Hide settlement of/  })).toHaveLength(3);
      expect(screen.getByText("Rejected")).toBeInTheDocument();
      expect(screen.getByText("Reversed")).toBeInTheDocument();
      expect(
        screen.getAllByRole("button", { name: /^Request reversal of settlement/  })
      ).toHaveLength(1);
    }
  );

  it("hides only after confirming the exact copy", async () => {
    let hidden = false;
    server.use(
      http.delete(`${API}/settlements/sr-1`, () => {
        hidden = true;
        return HttpResponse.json({ debt: {} });
      })
    );
    renderWithProviders(
      <DebtSettlementList viewerUserId="debtor" debt={debt([settlement()])} />
    );
    await userEvent.click(screen.getByRole("button", { name: /^Hide settlement of/  }));
    const dialog = screen.getByRole("dialog", { name: "Hide settlement?" });
    expect(
      within(dialog).getByText(
        "Removes it from your history only. The other person still sees it, and nothing else changes."
      )
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Hide" }));
    await waitFor(() => expect(hidden).toBe(true));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
  });

  it("disables hiding and reversal while an attempt is open", () => {
    renderWithProviders(
      <DebtSettlementList
        viewerUserId="creditor"
        debt={debt([settlement({ reversals: [reversal()] })])}
      />
    );
    expect(screen.getByRole("button", { name: /^Hide settlement of/  })).toBeDisabled();
    expect(screen.getByText(/A reversal is open/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Request reversal of settlement/  })
    ).not.toBeInTheDocument();
  });

  it("shows reversed history and the attempt timeline", () => {
    renderWithProviders(
      <DebtSettlementList
        viewerUserId="creditor"
        debt={debt([
          settlement({
            status: "reversed",
            reversals: [
              reversal({
                status: "approved",
                resolvedAt: "2026-01-02T12:00:00Z"
              }),
              reversal({ id: "void", status: "voided" })
            ]
          })
        ])}
      />
    );
    expect(screen.getByText("Reversed")).toBeInTheDocument();
    expect(screen.getAllByText(/Ana.*requested a reversal on/)).toHaveLength(2);
    expect(screen.getByText(/Approved by Sam.* on/)).toBeInTheDocument();
    expect(
      screen.getByText(/Closed because the shared expense was deleted/)
    ).toBeInTheDocument();
  });

  it("does not offer reversal on legacy unapplied history and excludes pending rows", () => {
    renderWithProviders(
      <DebtSettlementList
        viewerUserId="creditor"
        debt={debt([
          settlement({ applied: false }),
          settlement({ id: "pending", status: "pending" })
        ])}
      />
    );
    expect(screen.getAllByRole("button", { name: /^Hide settlement of/  })).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: /^Request reversal of settlement/  })
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Never applied/)).toBeInTheDocument();
  });

  it("opens the reversal dialog and shows server hide errors", async () => {
    server.use(
      http.delete(`${API}/settlements/sr-1`, () =>
        HttpResponse.json(
          { message: "A reversal is already pending" },
          { status: 409 }
        )
      )
    );
    renderWithProviders(
      <DebtSettlementList viewerUserId="debtor" debt={debt([settlement()])} />
    );
    await userEvent.click(
      screen.getByRole("button", { name: /^Request reversal of settlement/  })
    );
    expect(
      screen.getByText("Nothing changes until the other person approves the reversal.")
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: /^Hide settlement of/  }));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Hide" })
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A reversal is already pending"
    );
  });

  it("offers one-step undo only to the creditor of a direct settlement", () => {
    const direct = settlement({ direct: true });
    const { unmount } = renderWithProviders(<DebtSettlementList viewerUserId="creditor" debt={debt([direct])} />);
    expect(screen.getByRole("button", { name: /^Undo settlement of/ })).toHaveTextContent("Undo");
    unmount();
    renderWithProviders(<DebtSettlementList viewerUserId="debtor" debt={debt([direct])} />);
    expect(screen.getByRole("button", { name: /^Request reversal of settlement/ })).toBeInTheDocument();
  });

  it("tells whoever records the payment themselves to mark it as a settlement", () => {
    renderWithProviders(<DebtSettlementList viewerUserId="creditor" debt={debt([settlement({ direct: true })])} />);
    expect(screen.getByText(/tick “Settlement, not counted”/)).toBeInTheDocument();
  });

  it("says who undid a settlement instead of naming an approver", () => {
    const undone = reversal({ status: "approved", resolvedByUserId: "creditor", requestedByUserId: "creditor" });
    renderWithProviders(
      <DebtSettlementList viewerUserId="debtor" debt={debt([settlement({ status: "reversed", reversals: [undone] })])} />
    );
    expect(screen.getByText(/^Undone by/)).toBeInTheDocument();
    expect(screen.queryByText(/Approved by/)).not.toBeInTheDocument();
  });

  it("asks for approval instead of undoing when money is owed back to the other person", async () => {
    renderWithProviders(
      <DebtSettlementList viewerUserId="creditor" debt={{ ...debt([settlement({ direct: true })]), shareAmount: "0" }} />
    );
    await userEvent.click(screen.getByRole("button", { name: /^Request reversal of settlement/ }));
    expect(within(screen.getByRole("dialog")).getByText(/Nothing changes until/)).toBeInTheDocument();
  });

  it("does not call kept money returned", () => {
    const kept = settlement({ direct: true, debtorUserId: "creditor", creditorUserId: "debtor", note: "Kept by the person who was owed it; nothing was returned" });
    renderWithProviders(<DebtSettlementList viewerUserId="debtor" debt={debt([kept])} />);
    expect(screen.getByText(/Kept by the person/)).toBeInTheDocument();
    expect(screen.queryByText(/Money returned/)).not.toBeInTheDocument();
  });
});
