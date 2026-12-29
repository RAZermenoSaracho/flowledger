import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { submitOnEnter } from "../submitOnEnter";

function renderForm() {
  const onSubmit = vi.fn((event) => event.preventDefault());
  render(
    <form onSubmit={onSubmit}>
      <input aria-label="field" onKeyDown={submitOnEnter} />
    </form>
  );
  return { onSubmit, field: screen.getByLabelText("field") };
}

describe("submitOnEnter", () => {
  it("submits once on Enter and cancels the implicit submission", () => {
    const { onSubmit, field } = renderForm();
    expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(false);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("does not submit on auto-repeat, IME composition or other keys", () => {
    const { onSubmit, field } = renderForm();
    fireEvent.keyDown(field, { key: "Enter", repeat: true });
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    fireEvent.keyDown(field, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(field, { key: "a" });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
