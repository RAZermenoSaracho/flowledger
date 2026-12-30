import { render, screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Category } from "../../../../types/categories.types";
import { CategoryCard } from "../CategoryCard";

function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: "cat-1",
    name: "Groceries",
    type: "expense",
    color: "#176b52",
    isArchived: false,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides
  };
}

function makeActions() {
  return { onEdit: vi.fn(), onArchive: vi.fn(), onRestore: vi.fn(), onDelete: vi.fn() };
}

describe("CategoryCard", () => {
  it("renders name, type and an Archived badge", () => {
    render(<CategoryCard category={makeCategory({ isArchived: true })} />);
    expect(screen.getByText("Groceries")).toBeInTheDocument();
    expect(screen.getByText("Expense")).toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
  });

  it("has no actions menu without actions", () => {
    render(<CategoryCard category={makeCategory()} />);
    expect(screen.queryByRole("button", { name: "Actions for Groceries" })).not.toBeInTheDocument();
  });

  it("keeps actions in the menu even when the card is wide enough for buttons", () => {
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ width: 1200 } as DOMRect);
    render(<CategoryCard category={makeCategory()} actions={makeActions()} />);
    expect(screen.getByRole("button", { name: "Actions for Groceries" })).not.toHaveClass("hidden");
    for (const name of ["Archive", "Delete"]) {
      // The inline row stays mounted; `hidden` is what keeps it off screen.
      expect(screen.getByRole("button", { name }).parentElement).toHaveClass("hidden");
    }
    rect.mockRestore();
  });

  it("routes menu items to the matching handlers", async () => {
    const actions = makeActions();
    const user = userEvent.setup();
    render(<CategoryCard category={makeCategory()} actions={actions} />);

    for (const [name, handler] of [
      ["Archive", actions.onArchive],
      ["Delete", actions.onDelete]
    ] as const) {
      await user.click(screen.getByRole("button", { name: "Actions for Groceries" }));
      await user.click(screen.getByRole("menuitem", { name }));
      expect(handler).toHaveBeenCalledTimes(1);
    }
  });

  it("starts the edit from the card itself and has no Edit menu item", async () => {
    const actions = makeActions();
    const user = userEvent.setup();
    render(<CategoryCard category={makeCategory()} actions={actions} />);

    await user.click(screen.getByRole("button", { name: "Groceries" }));
    expect(actions.onEdit).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Actions for Groceries" }));
    expect(screen.queryByRole("menuitem", { name: "Edit" })).not.toBeInTheDocument();
  });

  it("is not clickable when read-only", () => {
    render(<CategoryCard category={makeCategory()} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers Restore instead of Archive for an archived category", async () => {
    const actions = makeActions();
    const user = userEvent.setup();
    render(<CategoryCard category={makeCategory({ isArchived: true })} actions={actions} />);

    await user.click(screen.getByRole("button", { name: "Actions for Groceries" }));
    expect(screen.queryByRole("menuitem", { name: "Archive" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Restore" }));
    expect(actions.onRestore).toHaveBeenCalled();
  });

  it("renders the edit form in place and wires Save and Cancel", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onCancelEdit = vi.fn();
    const user = userEvent.setup();
    render(
      <CategoryCard category={makeCategory()} isEditing onSave={onSave} onCancelEdit={onCancelEdit} />
    );

    expect(screen.getByLabelText("Name")).toHaveValue("Groceries");
    await user.type(screen.getByLabelText("Name"), "!");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onSave).toHaveBeenCalledWith({ name: "Groceries!", type: "expense", color: "#176b52" });

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancelEdit).toHaveBeenCalled();
  });

  it("asks for the whole group's calculation on a group budget, leaving month and currency to the server", async () => {
    let asked: URL | undefined;
    server.use(
      http.get("http://localhost:4000/reports/category-records", ({ request }) => {
        asked = new URL(request.url);
        return HttpResponse.json({ scope: "group", currency: "MXN", total: "0", rounding: "0", reconciled: true, settlements: { count: 0, rows: [] }, partial: false, lines: [] });
      })
    );
    renderWithProviders(
      <CategoryCard category={makeCategory({ groupId: "g1" })} budget={{ categoryId: "cat-1", name: "Groceries", currency: "MXN", limit: "10", spent: "0", remaining: "10", percent: 0, partial: false }} />
    );

    await userEvent.click(screen.getByRole("button", { name: /^How is .* calculated\?$/ }));

    expect(await screen.findByText(/Counts the whole group/)).toBeInTheDocument();
    expect([asked!.searchParams.get("scope"), asked!.searchParams.get("dateFrom")]).toEqual(["group", null]);
  });
});
