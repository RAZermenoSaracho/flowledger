import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DeleteAccountDialog } from "../DeleteAccountDialog";

function setup() {
  const handlers = { onConfirm: vi.fn(), onArchive: vi.fn(), onCancel: vi.fn() };
  render(<DeleteAccountDialog accountName="Main" transactionCount={3} holdingCount={1} {...handlers} />);
  return handlers;
}

describe("DeleteAccountDialog", () => {
  it("states the consequences with the counts and recommends archiving", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "Delete account?" })).toBeInTheDocument();
    expect(screen.getByText(/cannot be undone/)).toBeInTheDocument();
    expect(screen.getByText(/3 transactions are kept/)).toBeInTheDocument();
    expect(screen.getByText(/1 holding is deleted/)).toBeInTheDocument();
    expect(screen.getByText(/Archiving instead/)).toBeInTheDocument();
    expect(screen.getByText("Notification models that use it need a new choice.")).toBeInTheDocument();
  });

  it("says that a card's income stays a card credit", () => {
    render(<DeleteAccountDialog accountName="Visa" transactionCount={2} holdingCount={0} isCreditCard onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText(/stays marked as a card credit and is not counted as income/)).toBeInTheDocument();
  });

  it("enables delete only after the account name is typed", async () => {
    const { onConfirm } = setup();
    const user = userEvent.setup();
    const button = screen.getByRole("button", { name: "Delete account" });
    expect(button).toBeDisabled();
    await user.type(screen.getByLabelText(/Type Main to confirm/), "Main");
    await user.click(button);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("archives instead without deleting", async () => {
    const { onArchive, onConfirm } = setup();
    await userEvent.setup().click(screen.getByRole("button", { name: "Archive instead" }));
    expect(onArchive).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
