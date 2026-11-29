import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DeleteTransactionDialog } from "../DeleteTransactionDialog";

describe("DeleteTransactionDialog", () => {
  it("shows the preserved-records message and wires both actions", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const user = userEvent.setup();
    render(<DeleteTransactionDialog onConfirm={onConfirm} onCancel={onCancel} />);

    const dialog = screen.getByRole("dialog", { name: "Delete transaction?" });
    expect(dialog).toHaveTextContent(
      "This transaction will be permanently deleted. Related shared expenses, participants, debts, and settlements will be preserved, but may no longer have a link to the original transaction."
    );
    await user.click(screen.getByRole("button", { name: "Delete transaction" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
