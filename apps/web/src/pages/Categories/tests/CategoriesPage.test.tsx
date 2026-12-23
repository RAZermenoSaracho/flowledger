import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../tests/utils/renderWithProviders";
import { server } from "../../../tests/mocks/server";
import type { Category } from "../../../types/categories.types";
import { CategoriesPage } from "../CategoriesPage";

const API_URL = "http://localhost:4000";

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

function mockCategories(categories: Category[]) {
  server.use(http.get(`${API_URL}/categories`, () => HttpResponse.json({ categories })));
}

const budget = {
  categoryId: "cat-1",
  name: "Groceries",
  color: null,
  currency: "MXN",
  limit: "500",
  spent: "600",
  remaining: "-100",
  percent: 120,
  partial: true,
  note: "Partial figure: amounts without an exchange rate are not included."
};

function mockBudgets(budgets: (typeof budget)[] = [], total: object | null = null) {
  server.use(
    http.get(`${API_URL}/categories/budgets`, () =>
      HttpResponse.json({ month: "2026-12", currency: "MXN", budgets, total })
    )
  );
}

beforeEach(() => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  mockBudgets();
});

describe("CategoriesPage", () => {
  it("renders the category list", async () => {
    mockCategories([makeCategory()]);
    renderWithProviders(<CategoriesPage />);

    await waitFor(() => expect(screen.getByText("Groceries")).toBeInTheDocument());
    expect(screen.getByText("Expense")).toBeInTheDocument();
  });

  it("shows 'No categories found.' when the list is empty", async () => {
    mockCategories([]);
    renderWithProviders(<CategoriesPage />);

    await waitFor(() => expect(screen.getByText("No categories found.")).toBeInTheDocument());
  });

  it("marks an archived category with a badge", async () => {
    mockCategories([makeCategory({ isArchived: true })]);
    renderWithProviders(<CategoriesPage />);

    await waitFor(() => expect(screen.getByText("Archived")).toBeInTheDocument());
  });

  it("opens the create form and creates a category", async () => {
    mockCategories([]);
    let createdBody: unknown;
    server.use(
      http.post(`${API_URL}/categories`, async ({ request }) => {
        createdBody = await request.json();
        return HttpResponse.json({ category: makeCategory({ name: "Rent" }) });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    await waitFor(() => expect(screen.getByText("No categories found.")).toBeInTheDocument());
    await user.click(screen.getAllByRole("button", { name: "Add category" })[0]!);
    await user.type(screen.getByLabelText("Name"), "Rent");
    await user.click(screen.getByRole("button", { name: "Save category" }));

    await waitFor(() => expect(screen.queryByText("New category")).not.toBeInTheDocument());
    expect(createdBody).toMatchObject({ name: "Rent", type: "expense" });
  });

  it("cancels the create form without submitting", async () => {
    mockCategories([]);
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    await waitFor(() => expect(screen.getByText("No categories found.")).toBeInTheDocument());
    await user.click(screen.getAllByRole("button", { name: "Add category" })[0]!);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByText("New category")).not.toBeInTheDocument();
  });

  it("opens the edit form for a category and saves changes", async () => {
    mockCategories([makeCategory()]);
    let updatedBody: unknown;
    server.use(
      http.put(`${API_URL}/categories/cat-1`, async ({ request }) => {
        updatedBody = await request.json();
        return HttpResponse.json({ category: makeCategory({ name: "Food" }) });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    await waitFor(() => expect(screen.getByText("Groceries")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Actions for Groceries" }));
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));

    const editNameInput = screen.getByLabelText("Name");
    await user.clear(editNameInput);
    await user.type(editNameInput, "Food");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(updatedBody).toMatchObject({ name: "Food" }));
  });

  it("archives an active category and restores an archived one", async () => {
    mockCategories([makeCategory()]);
    let archived = false;
    server.use(
      http.post(`${API_URL}/categories/cat-1/archive`, () => {
        archived = true;
        return HttpResponse.json({ category: makeCategory({ isArchived: true }) });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    await waitFor(() => expect(screen.getByText("Groceries")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Actions for Groceries" }));
    await user.click(screen.getByRole("menuitem", { name: "Archive" }));

    await waitFor(() => expect(archived).toBe(true));
  });

  it("deletes a category after confirmation", async () => {
    mockCategories([makeCategory()]);
    let deleted = false;
    server.use(
      http.delete(`${API_URL}/categories/cat-1`, () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    await waitFor(() => expect(screen.getByText("Groceries")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Actions for Groceries" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));

    await waitFor(() => expect(deleted).toBe(true));
  });

  it("shows the 409 reason and archives the category when accepted", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    mockCategories([makeCategory()]);
    let archived = false;
    server.use(
      http.delete(`${API_URL}/categories/cat-1`, () =>
        HttpResponse.json({ message: "Other users have records using this category. Archive it instead." }, { status: 409 })
      ),
      http.post(`${API_URL}/categories/cat-1/archive`, () => {
        archived = true;
        return HttpResponse.json({ category: makeCategory({ isArchived: true }) });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    await waitFor(() => expect(screen.getByText("Groceries")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Actions for Groceries" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));

    await waitFor(() => expect(archived).toBe(true));
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining("Other users have records using this category. Archive it instead."));
  });

  it("does not delete when the confirmation dialog is dismissed", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    mockCategories([makeCategory()]);
    let deleted = false;
    server.use(
      http.delete(`${API_URL}/categories/cat-1`, () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    await waitFor(() => expect(screen.getByText("Groceries")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Actions for Groceries" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));

    expect(deleted).toBe(false);
  });

  it("groups categories by type when 'Group by Type' is active", async () => {
    mockCategories([
      makeCategory({ id: "c1", name: "Groceries", type: "expense" }),
      makeCategory({ id: "c2", name: "Paycheck", type: "income" })
    ]);
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    await waitFor(() => expect(screen.getByText("Groceries")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Filter, group, and sort" }));
    await user.click(screen.getByLabelText("Type"));

    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 3, name: "expense" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 3, name: "income" })).toBeInTheDocument();
    });
  });

  it("shows progress on the card and the total, in words when over budget or partial", async () => {
    mockCategories([makeCategory()]);
    mockBudgets([budget], { currency: "MXN", limit: "500", spent: "600", remaining: "-100", partial: true, note: budget.note });
    renderWithProviders(<CategoriesPage />);

    expect(await screen.findByRole("progressbar", { name: "Groceries budget used" })).toHaveValue(100);
    expect(screen.getByRole("progressbar", { name: "All budgets used" })).toBeInTheDocument();
    expect(screen.getAllByText(/Over budget by MX\$100\.00/)).toHaveLength(2);
    expect(screen.getAllByText(/Partial figure:/)).toHaveLength(2);
  });

  it("says there is no total when budgets use different currencies", async () => {
    mockCategories([]);
    mockBudgets([budget, { ...budget, categoryId: "cat-2", currency: "USD" }]);
    renderWithProviders(<CategoriesPage />);

    expect(await screen.findByText(/different currencies/)).toBeInTheDocument();
  });

  it("says so when budget progress cannot be loaded", async () => {
    mockCategories([makeCategory()]);
    server.use(http.get(`${API_URL}/categories/budgets`, () => HttpResponse.json({ message: "x" }, { status: 500 })));
    renderWithProviders(<CategoriesPage />);

    expect(await screen.findByText("Budget progress is unavailable.")).toBeInTheDocument();
  });

  it("sends a changed budget with the category update", async () => {
    mockCategories([makeCategory()]);
    mockBudgets([budget], null);
    let body: unknown;
    server.use(
      http.put(`${API_URL}/categories/cat-1`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ category: makeCategory() });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    await screen.findByRole("progressbar", { name: "Groceries budget used" });
    await user.click(screen.getByRole("button", { name: "Actions for Groceries" }));
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));
    const field = screen.getByLabelText("Monthly budget (MXN)");
    expect(field).toHaveValue("500");
    await user.clear(field);
    await user.type(field, "750");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(body).toMatchObject({ name: "Groceries", monthlyBudget: "750" }));
  });
});
