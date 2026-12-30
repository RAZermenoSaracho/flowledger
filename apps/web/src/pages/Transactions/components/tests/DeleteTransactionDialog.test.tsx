import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DeleteTransactionDialog } from "../DeleteTransactionDialog";

describe("DeleteTransactionDialog", () => {
  it("warns that the delete cannot be undone and wires both actions", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const user = userEvent.setup();
    render(<DeleteTransactionDialog onConfirm={onConfirm} onCancel={onCancel} />);

    const dialog = screen.getByRole("dialog", { name: "Delete transaction?" });
    expect(dialog).toHaveTextContent("cannot be restored");
    expect(screen.queryByRole("button", { name: "Only remove my record" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete transaction" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("lists who is affected and offers cancelling the shares or only removing the record", async () => {
    const onConfirm = vi.fn();
    const onKeep = vi.fn();
    const user = userEvent.setup();
    const consequences = [
      { participantId: "p", participantName: "@bea", currency: "MXN", from: "100", to: "0", paid: "100", acceptance: "accepted", pendingRequestIds: [] }
    ];
    render(<DeleteTransactionDialog confirmation={{ consequences, confirm: "x" }} onConfirm={onConfirm} onKeep={onKeep} onCancel={vi.fn()} />);

    expect(screen.getByRole("dialog")).toHaveTextContent("@bea");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Only remove my record" }));
    await user.click(screen.getByRole("button", { name: "Delete and cancel shares" }));
    expect(onKeep).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
