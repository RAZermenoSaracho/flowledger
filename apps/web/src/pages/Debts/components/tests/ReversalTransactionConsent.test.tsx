import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { ReversalTransactionConsent } from "../ReversalTransactionConsent";
import { ownTransaction } from "./reversalFixtures";

describe("ReversalTransactionConsent", () => {
  it("loads only the own transaction and captures its timestamp", async () => {
    const change = vi.fn();
    server.use(
      http.get("http://localhost:4000/transactions/tx-own", () =>
        HttpResponse.json({ transaction: ownTransaction })
      )
    );
    renderWithProviders(
      <ReversalTransactionConsent
        transactionId="tx-own"
        consent={{ removeMyTransaction: false }}
        onChange={change}
      />
    );
    expect(await screen.findByText(/Dinner payment/)).toHaveTextContent(
      "40.00"
    );
    await userEvent.click(screen.getByRole("checkbox"));
    expect(change).toHaveBeenCalledWith({
      removeMyTransaction: true,
      ownTransactionUpdatedAt: ownTransaction.updatedAt
    });
  });

  it("keeps a missing transaction without offering consent", async () => {
    server.use(
      http.get("http://localhost:4000/transactions/missing", () =>
        HttpResponse.json({ message: "Transaction not found" }, { status: 404 })
      )
    );
    renderWithProviders(
      <ReversalTransactionConsent
        transactionId="missing"
        consent={{ removeMyTransaction: false }}
        onChange={() => {}}
      />
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your transaction will be kept"
    );
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });
});
