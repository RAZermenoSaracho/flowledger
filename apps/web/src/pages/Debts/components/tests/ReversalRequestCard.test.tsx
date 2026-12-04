import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { ReversalRequestCard } from "../ReversalRequestCard";
import { reversal, settlement, ownTransaction } from "./reversalFixtures";

const API = "http://localhost:4000";

function forMe(onFeedback = vi.fn(), overrides = {}) {
  renderWithProviders(
    <ReversalRequestCard
      reversal={reversal(overrides)}
      request={settlement()}
      variant="forMe"
      onFeedback={onFeedback}
    />
  );
  return onFeedback;
}

describe("ReversalRequestCard forMe", () => {
  it("explains the consequences, the requester's choice and the consent", async () => {
    server.use(
      http.get(`${API}/transactions/tx-own`, () =>
        HttpResponse.json({ transaction: ownTransaction })
      )
    );
    forMe(vi.fn(), { requesterRemovesTransaction: true });
    expect(screen.getByText("Dinner")).toBeInTheDocument();
    expect(screen.getByText(/becomes outstanding again/)).toBeInTheDocument();
    expect(
      screen.getByText(/Ana.*chose to also remove their own transaction/)
    ).toBeInTheDocument();
    expect(await screen.findByText(/Leave unchecked to keep/)).toBeInTheDocument();
    expect(screen.getByText(/Approve reverses the settlement/)).toBeInTheDocument();
  });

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
              reversal: { settlementRequestId: "sr-1" },
              debt: {},
              message: "Your transaction was kept."
            });
          }
        )
      );
      const onFeedback = forMe();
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
      await waitFor(() =>
        expect(onFeedback).toHaveBeenCalledWith(
          expect.objectContaining({
            kind: "success",
            message: "Your transaction was kept.",
            link: expect.objectContaining({
              to: "/debts?tab=settled&settlementId=sr-1"
            })
          })
        )
      );
    }
  );

  it("disables every action while a decision is in flight so it cannot be submitted twice", async () => {
    let calls = 0;
    server.use(
      http.post(`${API}/settlement-reversals/rev-1/approve`, async () => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 100));
        return HttpResponse.json({ reversal: {}, debt: {}, message: "Done" });
      })
    );
    renderWithProviders(
      <ReversalRequestCard
        reversal={reversal()}
        variant="forMe"
        onFeedback={vi.fn()}
      />
    );
    const approve = screen.getByRole("button", { name: "Approve" });
    await userEvent.click(approve);
    await userEvent.click(approve);
    expect(approve).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
    await waitFor(() => expect(calls).toBe(1));
  });

  it("confirms before rejecting and reports the outcome", async () => {
    let rejected = false;
    server.use(
      http.post(`${API}/settlement-reversals/rev-1/reject`, () => {
        rejected = true;
        return HttpResponse.json({ reversal: {} });
      })
    );
    const onFeedback = forMe();
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(rejected).toBe(false);
    await userEvent.click(
      screen.getByRole("button", { name: "Reject reversal" })
    );
    await waitFor(() => expect(rejected).toBe(true));
    await waitFor(() =>
      expect(onFeedback).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "success",
          message: expect.stringContaining("Reversal rejected"),
          link: { to: "/debts?debtId=debt", label: "View the settlement history" }
        })
      )
    );
  });

  it("maps a 409 to the already-processed message", async () => {
    server.use(
      http.post(`${API}/settlement-reversals/rev-1/reject`, () =>
        HttpResponse.json({ message: "Already approved" }, { status: 409 })
      )
    );
    const onFeedback = forMe();
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Reject reversal" })
    );
    await waitFor(() =>
      expect(onFeedback).toHaveBeenCalledWith({
        kind: "error",
        message:
          "This request was already processed — the list has been refreshed."
      })
    );
  });
});

describe("ReversalRequestCard byMe", () => {
  function byMe(overrides = {}, onFeedback = vi.fn()) {
    renderWithProviders(
      <ReversalRequestCard
        reversal={reversal({ iRequested: true, ...overrides })}
        variant="byMe"
        request={settlement()}
        onFeedback={onFeedback}
      />
    );
    return onFeedback;
  }

  it("shows the counterparty, response state and the requester's own choice, without approve actions", () => {
    byMe({ ownRemovesTransaction: true });
    expect(screen.getByText("Awaiting their response")).toBeInTheDocument();
    expect(screen.getByText(/Sam.*has not responded yet/)).toBeInTheDocument();
    expect(screen.getByText(/You chose to also remove your own/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  });

  it("states the keep choice when consent was not given", () => {
    byMe({ ownRemovesTransaction: false });
    expect(screen.getByText(/You chose to keep your own transaction/)).toBeInTheDocument();
  });

  it("cancels through a confirmation dialog", async () => {
    let cancelled = false;
    server.use(
      http.post(`${API}/settlement-reversals/rev-1/cancel`, () => {
        cancelled = true;
        return HttpResponse.json({ reversal: {} });
      })
    );
    const onFeedback = byMe();
    await userEvent.click(screen.getByRole("button", { name: "Cancel request" }));
    expect(cancelled).toBe(false);
    await userEvent.click(
      screen.getAllByRole("button", { name: "Cancel request" }).at(-1)!
    );
    await waitFor(() => expect(cancelled).toBe(true));
    await waitFor(() =>
      expect(onFeedback).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "success" })
      )
    );
  });
});
