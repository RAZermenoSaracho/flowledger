import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import type { BindingOptions } from "../../types/notificationModels.types";
import { ModelSlotsTable } from "../ModelSlotsTable";

const slots = [{ key: "card", kind: "account" as const, label: "Card", required: true }];

function options(overrides: Partial<BindingOptions["account"][number]> = {}): BindingOptions {
  return {
    account: [
      { id: "a1", name: "Active", isArchived: false },
      { id: "a2", name: "Old", isArchived: true, ...overrides }
    ],
    category: [],
    group: []
  };
}

describe("ModelSlotsTable binding select", () => {
  const optionNames = () =>
    within(screen.getByLabelText("Bound account for card")).getAllByRole("option").map((o) => o.textContent);

  it.each([
    ["archived record hidden when not bound", {}, "", "Old", false],
    ["currently bound archived record kept and labelled", {}, "a2", "Old (archived)", true],
    ["restored record offered plainly", { isArchived: false }, "", "Old", true]
  ])("%s", (_name, overrides, bound, label, shown) => {
    renderWithProviders(
      <ModelSlotsTable slots={slots} bindings={bound ? { card: bound } : {}} options={options(overrides)} onChange={vi.fn()} />
    );
    expect(optionNames().includes(label)).toBe(shown);
    expect(optionNames()).toContain("Active");
  });
});
