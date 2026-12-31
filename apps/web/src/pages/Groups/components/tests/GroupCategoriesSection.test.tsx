import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { GROUP_TOTALS_NOTICE, OTHER_USERS_CATEGORY_RECORDS_MESSAGE } from "@flowledger/shared";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { TestRouter } from "../../../../tests/utils/TestRouter";
import type { Category } from "../../../../types/categories.types";
import { useGroupCategoryManagement } from "../../hooks/useGroupCategoryManagement";
import { GroupCategoriesSection } from "../GroupCategoriesSection";

const API_URL = "http://localhost:4000";

function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: "cat-1",
    groupId: "group-1",
    name: "Groceries",
    type: "expense",
    color: "#176b52",
    isArchived: false,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides
  };
}

function Harness({ canManageActive }: { canManageActive: boolean }) {
  const categoryManagement = useGroupCategoryManagement({
    selectedGroupId: "group-1",
    refreshSelectedGroup: async () => {}
  });
  return (
    <GroupCategoriesSection
      groupId="group-1"
      canManageActive={canManageActive}
      categoryManagement={categoryManagement}
    />
  );
}

function renderSection(canManageActive = true) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TestRouter>
        <Harness canManageActive={canManageActive} />
      </TestRouter>
    </QueryClientProvider>
  );
}

const noBudgets = { month: "2026-12", timeZone: "UTC", currency: "MXN", budgets: [], total: null, unbudgeted: null, spending: null, pending: [] };

function mockCategories(categories: Category[], budgets: object = noBudgets) {
  server.use(
    http.get(`${API_URL}/categories`, () => HttpResponse.json({ categories })),
    http.get(`${API_URL}/categories/budgets`, () => HttpResponse.json(budgets))
  );
}

async function openMenu(user: ReturnType<typeof userEvent.setup>, name: string, item: string) {
  await user.click(await screen.findByRole("button", { name: `Actions for ${name}` }));
  await user.click(screen.getByRole("menuitem", { name: item }));
}

describe("GroupCategoriesSection", () => {
  it("renders cards with name, type and Archived badge under the title", async () => {
    mockCategories([makeCategory(), makeCategory({ id: "cat-2", name: "Old", isArchived: true })]);
    renderSection();

    expect(await screen.findByText("Groceries")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Group categories" })).toBeInTheDocument();
    expect(screen.getAllByText("Expense")).toHaveLength(2);
    expect(screen.getByText("Archived")).toBeInTheDocument();
  });

  it("shows a loading state before the rows arrive, not the empty text", async () => {
    mockCategories([]);
    renderSection();
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(screen.queryByText("No group categories found.")).not.toBeInTheDocument();
    expect(await screen.findByText("No group categories found.")).toBeInTheDocument();
  });

  it("shows the empty state", async () => {
    mockCategories([]);
    renderSection();
    expect(await screen.findByText("No group categories found.")).toBeInTheDocument();
  });

  it("opens no other card while one is being edited, so typed input survives", async () => {
    mockCategories([makeCategory({ id: "a", name: "Alpha" }), makeCategory({ id: "b", name: "Beta" })]);
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole("button", { name: "Alpha" }));
    await user.type(screen.getByLabelText("Name"), " typed");
    expect(screen.queryByRole("button", { name: "Beta" })).not.toBeInTheDocument();
    await user.click(screen.getByText("Beta"));
    expect(screen.getByLabelText("Name")).toHaveValue("Alpha typed");

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Beta" })).toBeInTheDocument();
  });

  it("edits a card in place, leaving the others untouched", async () => {
    mockCategories([
      makeCategory({ id: "a", name: "Alpha" }),
      makeCategory({ id: "b", name: "Beta" }),
      makeCategory({ id: "c", name: "Gamma" })
    ]);
    let updatedBody: unknown;
    server.use(
      http.put(`${API_URL}/categories/b`, async ({ request }) => {
        updatedBody = await request.json();
        return HttpResponse.json({ category: makeCategory({ id: "b", name: "Food" }) });
      })
    );
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole("button", { name: "Beta" }));

    const name = screen.getByLabelText("Name");
    const cell = name.closest("div.rounded-md")!;
    const grid = cell.parentElement!.parentElement!;
    expect(grid.children[1]).toBe(cell.parentElement);
    expect(within(grid.children[0] as HTMLElement).getByText("Alpha")).toBeInTheDocument();
    expect(within(grid.children[2] as HTMLElement).getByText("Gamma")).toBeInTheDocument();

    await user.clear(name);
    await user.type(name, "Food");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(updatedBody).toMatchObject({ name: "Food" }));
    await waitFor(() => expect(screen.queryByLabelText("Name")).not.toBeInTheDocument());
  });

  it("cancels an edit without saving", async () => {
    mockCategories([makeCategory()]);
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole("button", { name: "Groceries" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
    expect(screen.getByText("Groceries")).toBeInTheDocument();
  });

  it("archives an active category from the menu", async () => {
    mockCategories([makeCategory()]);
    let archived = false;
    server.use(
      http.post(`${API_URL}/categories/cat-1/archive`, () => {
        archived = true;
        return HttpResponse.json({ category: makeCategory({ isArchived: true }) });
      })
    );
    const user = userEvent.setup();
    renderSection();

    await openMenu(user, "Groceries", "Archive");
    await waitFor(() => expect(archived).toBe(true));
  });

  it("restores an archived category from the menu", async () => {
    mockCategories([makeCategory({ isArchived: true })]);
    let restored = false;
    server.use(
      http.post(`${API_URL}/categories/cat-1/restore`, () => {
        restored = true;
        return HttpResponse.json({ category: makeCategory() });
      })
    );
    const user = userEvent.setup();
    renderSection();

    await openMenu(user, "Groceries", "Restore");
    await waitFor(() => expect(restored).toBe(true));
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
    renderSection();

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
    renderSection();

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
    renderSection();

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
    renderSection();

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
    renderSection();

    await user.click(await screen.findByRole("button", { name: "Actions for Groceries" }));
    await user.click(screen.getByRole("menuitem", { name: label }));
    expect(await screen.findByRole("alert")).toHaveTextContent(`Cannot ${path}`);
  });

  it("creates a category through the modal and closes it", async () => {
    mockCategories([]);
    let createdBody: unknown;
    server.use(
      http.post(`${API_URL}/groups/group-1/categories`, async ({ request }) => {
        createdBody = await request.json();
        return HttpResponse.json({ category: makeCategory({ name: "Rent" }) });
      })
    );
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole("button", { name: "Add category" }));
    const dialog = screen.getByRole("dialog", { name: "New group category" });
    await user.type(within(dialog).getByLabelText("Name"), "Rent");
    await user.click(within(dialog).getByRole("button", { name: "Add category" }));

    await waitFor(() => expect(createdBody).toMatchObject({ name: "Rent", type: "expense" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps the modal open with the error and entered values when create fails", async () => {
    mockCategories([]);
    server.use(
      http.post(`${API_URL}/groups/group-1/categories`, () =>
        HttpResponse.json({ message: "Duplicate category" }, { status: 409 })
      )
    );
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole("button", { name: "Add category" }));
    const dialog = screen.getByRole("dialog", { name: "New group category" });
    await user.type(within(dialog).getByLabelText("Name"), "Rent");
    await user.click(within(dialog).getByRole("button", { name: "Add category" }));

    expect(await within(dialog).findByRole("alert")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Name")).toHaveValue("Rent");
  });

  it("closes a pristine modal without confirming, and confirms before discarding input", async () => {
    mockCategories([]);
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole("button", { name: "Add category" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add category" }));
    await user.type(screen.getByLabelText("Name"), "Rent");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    const confirm = within(screen.getByRole("dialog", { name: "Discard unsaved changes?" }));
    await user.click(confirm.getByRole("button", { name: "Cancel" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Rent");

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows no menu and no + for a viewer who cannot manage", async () => {
    mockCategories([makeCategory()]);
    renderSection(false);

    await screen.findByText("Groceries");
    expect(screen.queryByRole("button", { name: "Add category" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Actions for Groceries" })).not.toBeInTheDocument();
  });

  const figures = { limit: "8000", spent: "5000", remaining: "3000", percent: 62.5, partial: false };
  const spending = { currency: "MXN", spent: "250", partial: false };

  it("shows the summed budget, spending outside it, the notice and each card's progress", async () => {
    mockCategories([makeCategory()], {
      ...noBudgets,
      budgets: [{ ...figures, limit: "5000", spent: "4000", remaining: "1000", percent: 80, categoryId: "cat-1", name: "Groceries", currency: "MXN" }],
      total: { ...figures, currency: "MXN" },
      unbudgeted: spending,
      spending: { ...spending, spent: "5250" }
    });
    renderSection(false);

    expect(await screen.findByRole("progressbar", { name: "Group budget used" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Groceries budget used" })).toBeInTheDocument();
    expect(screen.getByText(/62\.5%/)).toBeInTheDocument();
    expect(screen.getByText(/Outside budget limits:/)).toHaveTextContent("250");
    expect(screen.getByText(/All group spending:/)).toHaveTextContent("5,250");
    expect(screen.getByText(GROUP_TOTALS_NOTICE)).toBeInTheDocument();
  });

  it("shows a limit in another currency as not counted and saves it again in the group currency", async () => {
    mockCategories([makeCategory()], {
      ...noBudgets,
      currency: "USD",
      pending: [{ categoryId: "cat-1", name: "Groceries", limit: "5000", currency: "MXN" }]
    });
    let body: Record<string, unknown> | undefined;
    server.use(
      http.put(`${API_URL}/categories/cat-1`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ category: makeCategory() });
      })
    );
    const user = userEvent.setup();
    renderSection();

    expect(await screen.findByText(/is not counted until it is set again/)).toBeInTheDocument();
    expect(screen.getByText(/Incomplete: no limit counts/)).toBeInTheDocument();
    await user.click(screen.getByText("Groceries"));
    const field = await screen.findByLabelText("Monthly budget (USD)");
    await user.clear(field);
    await user.type(field, "300");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(body).toMatchObject({ monthlyBudget: "300", monthlyBudgetCurrency: "USD" }));
  });

  it("asks for a group currency before any budget", async () => {
    mockCategories([], { ...noBudgets, currency: null });
    renderSection();

    expect(await screen.findByText("Set the group currency on the General tab to add budgets.")).toBeInTheDocument();
  });
});
