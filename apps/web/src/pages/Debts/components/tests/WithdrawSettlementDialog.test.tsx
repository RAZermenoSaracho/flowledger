import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { WithdrawSettlementDialog } from "../WithdrawSettlementDialog";
import { settlement } from "./reversalFixtures";

describe("WithdrawSettlementDialog", () => {
  it("states the amount and closes after the withdrawal", async () => {
    server.use(http.post("http://localhost:4000/settlements/:id/withdraw", () => HttpResponse.json({ settlementRequest: {} })));
    const onClose = vi.fn();
    renderWithProviders(<WithdrawSettlementDialog request={settlement({ status: "pending" })} onClose={onClose} />);
    expect(screen.getByText(/will be withdrawn and the other person will be notified/)).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("button", { name: "Withdraw" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});
