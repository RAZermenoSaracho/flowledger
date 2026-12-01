import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { PendingReversalCard } from "../PendingReversalCard";
import { reversal, settlement, ownTransaction } from "./reversalFixtures";

const API = "http://localhost:4000";

describe("PendingReversalCard", () => {
  it.each([false, true])(
    "approves with consent %s tied to the own transaction version",
    async (checked) => {
      let body: unknown;
      server.use(
        http.get(`${API}/transactions/tx-own`, () =>
          HttpResponse.json({ transaction: ownTransaction })
        ),
        http.post(
          `${API}/settlement-reversals/rev-1/approve`,
          async ({ request }) => {
            body = await request.json();
            return HttpResponse.json({
              reversal: {},
              debt: {},
              message:
                "Your transaction was kept because it was edited; delete or adjust it yourself."
            });
          }
        )
      );
      renderWithProviders(
        <PendingReversalCard reversal={reversal()} request={settlement()} />
      );
      expect(
        screen.getByText(/Ana.*requested a reversal.*Dinner/)
      ).toBeInTheDocument();
      const checkbox = await screen.findByRole("checkbox");
      expect(checkbox).not.toBeChecked();
      if (checked) await userEvent.click(checkbox);
      await userEvent.click(screen.getByRole("button", { name: "Approve" }));
      await waitFor(() =>
        expect(body).toEqual(
          checked
            ? {
                removeMyTransaction: true,
                ownTransactionUpdatedAt: ownTransaction.updatedAt
              }
            : { removeMyTransaction: false }
        )
      );
      expect(await screen.findByRole("status")).toHaveTextContent(
        "delete or adjust it yourself"
      );
    }
  );

  it("rejects an incoming reversal", async () => {
    let rejected = false;
    server.use(
      http.post(`${API}/settlement-reversals/rev-1/reject`, () => {
        rejected = true;
        return HttpResponse.json({ reversal: {} });
      })
    );
    const onResolved = vi.fn();
    renderWithProviders(
      <PendingReversalCard reversal={reversal()} onResolved={onResolved} />
    );
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(rejected).toBe(true));
    await waitFor(() =>
      expect(onResolved).toHaveBeenCalledWith("Reversal rejected.")
    );
  });

  it("lets the requester cancel while waiting", async () => {
    let cancelled = false;
    server.use(
      http.post(`${API}/settlement-reversals/rev-1/cancel`, () => {
        cancelled = true;
        return HttpResponse.json({ reversal: {} });
      })
    );
    renderWithProviders(
      <PendingReversalCard reversal={reversal({ iRequested: true })} />
    );
    expect(screen.getByText(/Waiting for Sam/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Approve" })
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(cancelled).toBe(true));
  });

  it("preserves the server error on an already resolved attempt", async () => {
    server.use(
      http.post(`${API}/settlement-reversals/rev-1/reject`, () =>
        HttpResponse.json({ message: "Already approved" }, { status: 409 })
      )
    );
    renderWithProviders(<PendingReversalCard reversal={reversal()} />);
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Already approved"
    );
  });
});
