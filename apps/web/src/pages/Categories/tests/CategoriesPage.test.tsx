import { screen, waitFor, within } from "@testing-library/react";
import { OTHER_USERS_CATEGORY_RECORDS_MESSAGE } from "@flowledger/shared";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { Link } from "react-router-dom";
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
  mockBudgets();
});

describe("CategoriesPage", () => {
  it("lists this month's Group category spending without a limit", async () => {
    server.use(
      http.get(`${API_URL}/categories/budgets`, () =>
        HttpResponse.json({
          month: "2026-12",
          currency: "MXN",
          budgets: [],
          total: null,
          groupSpending: [{ categoryId: "g-c", name: "Meals", groupId: "g1", groupName: "Flat", currency: "MXN", spent: "120", partial: false }]
        })
      )
    );
    renderWithProviders(<CategoriesPage />);
    expect(await screen.findByText("Flat · Meals")).toBeInTheDocument();
    expect(screen.getByText(/120\.00/)).toBeInTheDocument();
  });

  it("says when a budget figure lost a deleted account's currency", async () => {
    mockCategories([]);
    server.use(
      http.get(`${API_URL}/categories/budgets`, () =>
        HttpResponse.json({ month: "2026-12", currency: "MXN", budgets: [budget], total: null, disclosures: ["deleted_account_currency_unknown"] })
      )
    );
    renderWithProviders(<CategoriesPage />);

    expect(await screen.findByText(/came from a deleted account whose currency was not kept/)).toBeInTheDocument();
  });

  it("says it for Group category spending when there is no personal limit", async () => {
    mockCategories([]);
    server.use(
      http.get(`${API_URL}/categories/budgets`, () =>
        HttpResponse.json({ month: "2026-12", currency: "MXN", budgets: [], total: null, disclosures: ["deleted_account_currency_unknown"] })
      )
    );
    renderWithProviders(<CategoriesPage />);

    expect(await screen.findByText(/came from a deleted account whose currency was not kept/)).toBeInTheDocument();
  });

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

  it("says which shares are left out because their date is unknown, even with no budgets", async () => {
    server.use(
      http.get(`${API_URL}/categories/budgets`, () =>
        HttpResponse.json({ month: "2026-12", currency: "MXN", budgets: [], total: null, undatedShares: ["40 MXN"] })
      )
    );
    renderWithProviders(<CategoriesPage />);

    expect(await screen.findByText("Partial total. Shares with an unknown date are not included: 40 MXN")).toBeInTheDocument();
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
    await user.click(screen.getByRole("button", { name: "Groceries" }));

    const editNameInput = screen.getByLabelText("Name");
    await user.clear(editNameInput);
    await user.type(editNameInput, "Food");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(updatedBody).toMatchObject({ name: "Food" }));
  });

  it("opens no other card while one is being edited, so typed input survives", async () => {
    mockCategories([makeCategory(), makeCategory({ id: "cat-2", name: "Rent" })]);
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    await user.click(await screen.findByRole("button", { name: "Groceries" }));
    await user.type(screen.getByLabelText("Name"), " typed");
    expect(screen.queryByRole("button", { name: "Rent" })).not.toBeInTheDocument();
    await user.click(screen.getByText("Rent"));
    expect(screen.getByLabelText("Name")).toHaveValue("Groceries typed");

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Rent" })).toBeInTheDocument();
  });

  it("lets cards open again when a search hides the card being edited", async () => {
    server.use(
      http.get(`${API_URL}/categories`, ({ request }) => {
        const searched = decodeURIComponent(request.url).includes("Rent");
        const rent = makeCategory({ id: "cat-2", name: "Rent" });
        return HttpResponse.json({ categories: searched ? [rent] : [makeCategory(), rent] });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    await user.click(await screen.findByRole("button", { name: "Groceries" }));
    await user.type(screen.getByRole("searchbox"), "Rent{Enter}");

    expect(await screen.findByRole("button", { name: "Rent" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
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

  async function openDelete(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole("button", { name: "Actions for Groceries" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    return within(screen.getByRole("dialog", { name: "Delete category?" }));
  }

  it("deletes only after the typed name, without a browser popup or a double request", async () => {
    mockCategories([makeCategory()]);
    let requests = 0;
    server.use(
      http.delete(`${API_URL}/categories/cat-1`, () => {
        requests += 1;
        return new HttpResponse(null, { status: 204 });
      })
    );
    const confirm = vi.spyOn(window, "confirm");
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    let dialog = await openDelete(user);
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    dialog = await openDelete(user);
    expect(dialog.getByRole("button", { name: "Delete category" })).toBeDisabled();
    expect(requests).toBe(0);
    await user.type(dialog.getByLabelText(/Type Groceries to confirm/), "Groceries");
    await user.dblClick(dialog.getByRole("button", { name: "Delete category" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(requests).toBe(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("keeps the dialog open on a refusal, removes deletion and archives instead", async () => {
    mockCategories([makeCategory()]);
    let archived = false;
    server.use(
      http.delete(`${API_URL}/categories/cat-1`, () =>
        HttpResponse.json({ message: OTHER_USERS_CATEGORY_RECORDS_MESSAGE }, { status: 409 })
      ),
      http.post(`${API_URL}/categories/cat-1/archive`, () => {
        archived = true;
        return HttpResponse.json({ category: makeCategory({ isArchived: true }) });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    const dialog = await openDelete(user);
    await user.type(dialog.getByLabelText(/Type Groceries to confirm/), "Groceries");
    await user.click(dialog.getByRole("button", { name: "Delete category" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent(OTHER_USERS_CATEGORY_RECORDS_MESSAGE);
    expect(dialog.queryByRole("button", { name: "Delete category" })).not.toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Archive instead" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(archived).toBe(true);
  });

  it("refreshes the list when the category is already gone, keeping the dialog without Delete", async () => {
    let categories = [makeCategory()];
    server.use(
      http.get(`${API_URL}/categories`, () => HttpResponse.json({ categories })),
      http.delete(`${API_URL}/categories/cat-1`, () => {
        categories = [];
        return HttpResponse.json({ message: "Category not found" }, { status: 404 });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    const dialog = await openDelete(user);
    await user.type(dialog.getByLabelText(/Type Groceries to confirm/), "Groceries");
    await user.click(dialog.getByRole("button", { name: "Delete category" }));

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Actions for Groceries" })).not.toBeInTheDocument()
    );
    expect(dialog.getByRole("alert")).toHaveTextContent("Category not found");
    expect(dialog.queryByRole("button", { name: "Delete category" })).not.toBeInTheDocument();
  });

  it("offers no Archive instead for an archived category and shows other errors in the dialog", async () => {
    mockCategories([makeCategory({ isArchived: true })]);
    server.use(
      http.delete(`${API_URL}/categories/cat-1`, () =>
        HttpResponse.json({ message: "Nope" }, { status: 500 })
      )
    );
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    const dialog = await openDelete(user);
    expect(dialog.queryByRole("button", { name: "Archive instead" })).not.toBeInTheDocument();
    await user.type(dialog.getByLabelText(/Type Groceries to confirm/), "Groceries");
    await user.click(dialog.getByRole("button", { name: "Delete category" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("Nope");
    expect(dialog.getByRole("button", { name: "Delete category" })).toBeEnabled();
  });

  it.each([
    ["archive", false, "Archive"],
    ["restore", true, "Restore"]
  ])("shows a refused %s on the card", async (path, isArchived, label) => {
    mockCategories([makeCategory({ isArchived })]);
    server.use(
      http.post(`${API_URL}/categories/cat-1/${path}`, () =>
        HttpResponse.json({ message: `Cannot ${path}` }, { status: 409 })
      )
    );
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    await user.click(await screen.findByRole("button", { name: "Actions for Groceries" }));
    await user.click(screen.getByRole("menuitem", { name: label }));
    expect(await screen.findByRole("alert")).toHaveTextContent(`Cannot ${path}`);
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
    await user.click(screen.getByRole("button", { name: "Groceries" }));
    const field = screen.getByLabelText("Monthly budget (MXN)");
    expect(field).toHaveValue("500");
    await user.clear(field);
    await user.type(field, "750");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(body).toMatchObject({ name: "Groceries", monthlyBudget: "750" }));
  });

  it("relabels the budget field after a save is refused", async () => {
    mockCategories([makeCategory()]);
    let currency = "MXN";
    server.use(
      http.get(`${API_URL}/categories/budgets`, () =>
        HttpResponse.json({ month: "2026-12", currency, budgets: [], total: null })
      ),
      http.put(`${API_URL}/categories/cat-1`, () => {
        currency = "USD";
        return HttpResponse.json({ message: "The budget currency is now USD" }, { status: 409 });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<CategoriesPage />);

    await user.click(await screen.findByRole("button", { name: "Groceries" }));
    await user.type(await screen.findByLabelText("Monthly budget (MXN)"), "750");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByLabelText("Monthly budget (USD)")).toHaveValue("750");
  });
});

it("asks before leaving a card with unsaved edits, and not once it is cancelled", async () => {
  mockCategories([makeCategory()]);
  const user = userEvent.setup();
  renderWithProviders(
    <>
      <Link to="/elsewhere">Elsewhere</Link>
      <CategoriesPage />
    </>
  );
  await user.click(await screen.findByRole("button", { name: /^Groceries/ }));
  await user.type(screen.getByLabelText("Name"), " more");
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  await user.click(screen.getByRole("link", { name: "Elsewhere" }));

  expect(screen.getByRole("dialog", { name: "Discard unsaved changes?" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Keep editing" }));
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await user.click(screen.getByRole("link", { name: "Elsewhere" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("asks before leaving a filled create form, and not once it is cancelled", async () => {
  mockCategories([]);
  const user = userEvent.setup();
  renderWithProviders(
    <>
      <Link to="/elsewhere">Elsewhere</Link>
      <CategoriesPage />
    </>
  );
  await user.click(screen.getAllByRole("button", { name: "Add category" })[0]!);
  await user.type(screen.getByLabelText("Name"), "Food");
  await user.click(screen.getByRole("link", { name: "Elsewhere" }));

  expect(screen.getByRole("dialog", { name: "Discard unsaved changes?" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Keep editing" }));
  expect(screen.getByLabelText("Name")).toHaveValue("Food");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await user.click(screen.getByRole("link", { name: "Elsewhere" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
