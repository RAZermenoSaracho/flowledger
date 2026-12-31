import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import type { Transaction } from "../../../../types/transactions.types";
import { TradeRecord } from "../TradeRecord";

const trade = {
  id: "tx-1",
  name: "Bought shares",
  amount: "400",
  accountAmount: "401.5",
  executionCurrency: "USD",
  type: "buy",
  date: "2026-01-15T12:00:00.000Z",
  account: { id: "acc-1", name: "Broker", currency: "USD" }
} as Transaction;

describe("TradeRecord", () => {
  it("shows the trade and its cash with nothing to edit or delete", () => {
    renderWithProviders(<TradeRecord transaction={trade} backLink={{ to: "/transactions", label: "Back" }} recordPager={undefined} />);

    expect(screen.getByText("Buy")).toBeInTheDocument();
    expect(screen.getByText("$401.50 out")).toBeInTheDocument();
    expect(screen.getByText(/cannot be created, changed or deleted yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("says a swap without a fee moved no cash", () => {
    renderWithProviders(
      <TradeRecord transaction={{ ...trade, type: "swap", accountAmount: null }} backLink={{ to: "/transactions", label: "Back" }} recordPager={undefined} />
    );

    expect(screen.getByText("None")).toBeInTheDocument();
  });
});
