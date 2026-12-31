import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { InvestmentSection } from "../InvestmentSection";

const draft = (extra: Record<string, unknown> = {}) =>
  ({
    values: { acceptsCrypto: false },
    fieldErrors: {},
    changedKeys: [],
    isSaving: false,
    setField: vi.fn(),
    ...extra
  }) as never;

describe("InvestmentSection", () => {
  it("toggles the draft flag from the keyboard", async () => {
    const setField = vi.fn();
    render(<InvestmentSection draft={draft({ setField })} />);
    const box = screen.getByRole("checkbox", { name: "Accepts crypto" });
    expect(box).not.toBeChecked();
    box.focus();
    await userEvent.setup().keyboard(" ");
    expect(setField).toHaveBeenCalledWith("acceptsCrypto", true);
  });

  it("shows a refusal at the checkbox", () => {
    render(<InvestmentSection draft={draft({ fieldErrors: { acceptsCrypto: "Remove the crypto first" } })} />);
    expect(screen.getByRole("checkbox")).toHaveAccessibleDescription("Remove the crypto first");
  });
});
