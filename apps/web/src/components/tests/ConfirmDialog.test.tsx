import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "../ConfirmDialog";

const setup = (props: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <ConfirmDialog
      title={'Revoke "Laptop"?'}
      body="Anything using this key will stop working immediately."
      confirmLabel="Revoke key"
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...props}
    />
  );
  return { onConfirm, onCancel };
};

describe("ConfirmDialog", () => {
  it("names the item, labels the dialog by it, and confirms", async () => {
    const { onConfirm } = setup();
    expect(screen.getByRole("dialog", { name: 'Revoke "Laptop"?' })).toBeInTheDocument();
    expect(screen.getByText(/stop working immediately/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Revoke key" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("shows the name to type with its spaces intact", async () => {
    setup({ requireText: "Two  spaces" });
    expect(screen.getByText("Two  spaces", { normalizer: (text) => text })).toHaveClass("whitespace-pre-wrap");
    await userEvent.setup().type(screen.getByRole("textbox"), "Two  spaces");
    expect(screen.getByRole("button", { name: "Revoke key" })).toBeEnabled();
  });

  it("disables confirm while pending", () => {
    setup({ pending: true });
    expect(screen.getByRole("button", { name: "Revoke key" })).toBeDisabled();
  });

  it("cancels via Cancel button and Escape", async () => {
    const { onCancel } = setup();
    await userEvent.setup().click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("keeps confirm disabled until the required text is typed exactly", async () => {
    const { onConfirm } = setup({ requireText: "Dinner" });
    const user = userEvent.setup();
    const confirm = screen.getByRole("button", { name: "Revoke key" });
    expect(confirm).toBeDisabled();

    await user.type(screen.getByLabelText(/Type Dinner to confirm/), "dinner");
    expect(confirm).toBeDisabled();

    await user.clear(screen.getByLabelText(/Type Dinner to confirm/));
    await user.type(screen.getByLabelText(/Type Dinner to confirm/), "Dinner");
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("shows no input without requireText and gives each instance its own title id", () => {
    setup();
    expect(screen.queryByRole("textbox")).toBeNull();
    const first = screen.getByRole("dialog").getAttribute("aria-labelledby");
    expect(first).toBeTruthy();
    expect(first).not.toBe("confirm-revoke-title");
  });

  it("renders rich body content and a secondary action that does not confirm", async () => {
    const onSecondary = vi.fn();
    const { onConfirm } = setup({
      body: <ul><li>3 transactions are kept</li></ul>,
      secondaryAction: { label: "Archive instead", onClick: onSecondary }
    });
    expect(screen.getByRole("listitem")).toHaveTextContent("3 transactions are kept");
    await userEvent.setup().click(screen.getByRole("button", { name: "Archive instead" }));
    expect(onSecondary).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
