import { screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../tests/mocks/server";
import { renderWithProviders } from "../../tests/utils/renderWithProviders";
import { ShareCategoryField } from "../ShareCategoryField";

describe("ShareCategoryField", () => {
  it("offers nothing from an archived Group and preselects Uncategorized", async () => {
    server.use(
      http.get("http://localhost:4000/categories", () =>
        HttpResponse.json({
          categories: [
            { id: "a", name: "Food", type: "expense" },
            { id: "b", name: "Rent", type: "expense", groupId: "old" }
          ]
        })
      ),
      http.get("http://localhost:4000/groups", () => HttpResponse.json({ groups: [{ id: "old", name: "Old flat", isArchived: true }] }))
    );
    renderWithProviders(<ShareCategoryField type="expense" value="" onChange={vi.fn()} />);

    expect(await screen.findByRole("option", { name: "Food" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Rent/ })).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Your category" })).toHaveValue("");
  });

  it("still names the archived category a share is filed under", async () => {
    server.use(
      http.get("http://localhost:4000/categories", () =>
        HttpResponse.json({ categories: [{ id: "a", name: "Old food", type: "expense", isArchived: true }] })
      ),
      http.get("http://localhost:4000/groups", () => HttpResponse.json({ groups: [] }))
    );
    renderWithProviders(<ShareCategoryField type="expense" value="a" onChange={vi.fn()} />);

    expect(await screen.findByRole("option", { name: "Old food" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Your category" })).toHaveValue("a");
  });

  it("calls a choice from a Group the viewer left \"Former group\"", async () => {
    server.use(
      http.get("http://localhost:4000/categories", () => HttpResponse.json({ categories: [] })),
      http.get("http://localhost:4000/groups", () => HttpResponse.json({ groups: [] }))
    );
    renderWithProviders(<ShareCategoryField type="expense" value="gone" onChange={vi.fn()} />);

    expect(await screen.findByRole("option", { name: "Former group" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Your category" })).toHaveValue("gone");
  });
});
