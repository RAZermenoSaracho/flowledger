import { act, screen, waitFor, within } from "@testing-library/react";
import { OTHER_USERS_GROUP_RECORDS_MESSAGE } from "@flowledger/shared";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../tests/utils/renderWithProviders";
import { createTestRouter } from "../../../tests/utils/TestRouter";
import { server } from "../../../tests/mocks/server";
import type { Group } from "../../../types/groups.types";
import { GroupDetailPage } from "../GroupDetailPage";

const API_URL = "http://localhost:4000";

const authedUser = {
  id: "user-1",
  name: "Jane",
  email: "jane@example.com",
  planType: "free" as const,
  mobileSidebarSide: "left" as const,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z"
};

function makeGroup(
  role: "admin" | "member" = "admin",
  overrides: Partial<Group> = {}
): Group {
  return {
    id: "group-1",
    name: "Roommates",
    description: "Shared apartment",
    ownerUserId: "user-1",
    isArchived: false,
    members: [
      {
        id: "m1",
        groupId: "group-1",
        userId: "user-1",
        role,
        user: {
          id: "user-1",
          username: "jane",
          nickname: null,
          displayName: "Jane"
        },
        createdAt: "",
        updatedAt: ""
      }
    ],
    categories: [],
    summary: { totalIncome: 1000, totalExpenses: 400, balance: 600 },
    createdAt: "",
    updatedAt: "",
    ...overrides
  };
}

function LocationProbe() {
  return <p data-testid="location">{useLocation().pathname}</p>;
}

function mock(
  group: Group | null,
  budgets: object = { month: "2026-12", currency: null, budgets: [], total: null, unbudgeted: null, spending: null, pending: [] }
) {
  server.use(
    http.post(`${API_URL}/auth/refresh`, () =>
      HttpResponse.json({ token: "tok", user: authedUser })
    ),
    http.get(`${API_URL}/groups`, () =>
      HttpResponse.json({ groups: group ? [group] : [] })
    ),
    http.get(`${API_URL}/groups/:id`, () =>
      group
        ? HttpResponse.json({ group })
        : new HttpResponse(null, { status: 400 })
    ),
    http.get(`${API_URL}/categories`, () =>
      HttpResponse.json({ categories: [] })
    ),
    http.get(`${API_URL}/categories/budgets`, () => HttpResponse.json(budgets))
  );
}

function renderDetail(id = "group-1") {
  return renderWithProviders(
    <Routes>
      <Route path="/groups" element={<LocationProbe />} />
      <Route path="/groups/:id" element={<GroupDetailPage />} />
    </Routes>,
    { withAuth: true, route: `/groups/${id}` }
  );
}

describe("GroupDetailPage", () => {
  it("shows General, Members, Categories and Transactions tabs with editable fields for an admin", async () => {
    mock(makeGroup());
    const user = userEvent.setup();
    renderDetail();

    expect(await screen.findByLabelText("Name")).toHaveValue("Roommates");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "General",
      "Members",
      "Categories",
      "Transactions"
    ]);
    expect(screen.getByText("Group summary")).toBeInTheDocument();
    expect(screen.queryByText("Latest Group Transactions")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Find app user")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Members" }));
    expect(screen.getByRole("button", { name: "Add member" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Categories" }));
    expect(screen.getByText("Group categories")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Edit" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Save" })
    ).not.toBeInTheDocument();
  });

  it("loads the Transactions tab range-paginated and scoped to the group", async () => {
    const queries: { where: unknown; pagination: unknown }[] = [];
    mock(makeGroup());
    server.use(
      http.get(`${API_URL}/transactions`, ({ request }) => {
        queries.push(JSON.parse(new URL(request.url).searchParams.get("query")!));
        return HttpResponse.json({
          data: [],
          meta: { total: 0, page: 1, pageSize: 20, pageCount: 0, hasNext: false, hasPrevious: false, executionTime: 1 }
        });
      })
    );
    renderDetail();

    await userEvent.click(await screen.findByRole("tab", { name: "Transactions" }));
    expect(await screen.findByText("No transactions for this group yet.")).toBeInTheDocument();
    expect(queries[0]).toMatchObject({
      where: { field: "groupId", op: "=", value: "group-1" },
      pagination: { kind: "range", offset: 0, limit: 20 }
    });
  });

  it("shows read-only fields and no management actions for a non-admin member", async () => {
    mock(makeGroup("member"));
    renderDetail();

    await screen.findByText("Group summary");
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Members" }));
    expect(screen.queryByRole("button", { name: "Add member" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Record actions" }));
    expect(screen.getByRole("menuitem", { name: "Leave group" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Delete" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Archive" })).not.toBeInTheDocument();
  });

  it("leaves the group after confirmation and returns to the overview", async () => {
    mock(makeGroup("member"));
    server.use(
      http.delete(`${API_URL}/groups/group-1/members/user-1`, () => {
        server.use(
          http.get(`${API_URL}/groups/:id`, () => HttpResponse.json({ message: "Group not found" }, { status: 404 }))
        );
        return new HttpResponse(null, { status: 204 });
      })
    );
    const user = userEvent.setup();
    renderDetail();

    await user.click(await screen.findByRole("button", { name: "Record actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Leave group" }));
    expect(screen.getByText("Leave Roommates?")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Leave group" }));

    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^\/groups$/));
    expect(screen.queryByText("Group not found")).not.toBeInTheDocument();
  });

  it("stays on the page and shows the last-admin message when leaving is refused", async () => {
    mock(makeGroup("admin"));
    server.use(
      http.delete(`${API_URL}/groups/group-1/members/user-1`, () =>
        HttpResponse.json({ message: "A group needs at least one admin." }, { status: 409 })
      )
    );
    const user = userEvent.setup();
    renderDetail();

    await user.click(await screen.findByRole("button", { name: "Record actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Leave group" }));
    await user.click(screen.getByRole("button", { name: "Leave group" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("A group needs at least one admin.");
    expect(screen.queryByTestId("location")).not.toBeInTheDocument();
  });

  it("keeps an archived group read-only for its admin but offers Restore", async () => {
    mock(makeGroup("admin", { isArchived: true }));
    renderDetail();

    await userEvent.click(
      await screen.findByRole("button", { name: "Record actions" })
    );
    expect(
      screen.getByRole("menuitem", { name: "Restore" })
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
  });

  it("shows not-found with a link back for a non-member or unknown id", async () => {
    mock(null);
    renderDetail("nope");

    expect(await screen.findByText("Group not found")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to groups" })
    ).toHaveAttribute("href", "/groups");
  });

  it("saves an edited name through the shared Save", async () => {
    mock(makeGroup());
    let body: unknown;
    server.use(
      http.put(`${API_URL}/groups/group-1`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ group: makeGroup() });
      })
    );
    const user = userEvent.setup();
    renderDetail();

    const name = await screen.findByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Flat");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(body).toMatchObject({ name: "Flat" }));
  });

  it("says which limits stop counting before an admin saves another currency", async () => {
    const limit = { categoryId: "c", name: "Food", currency: "MXN", limit: "5000", spent: "0", remaining: "5000", percent: 0, partial: false };
    mock(makeGroup("admin", { currency: "MXN" }), {
      month: "2026-12",
      currency: "MXN",
      budgets: [limit],
      total: null,
      unbudgeted: null,
      spending: null,
      pending: []
    });
    server.use(http.get(`${API_URL}/currencies`, () => HttpResponse.json({ fiat: [{ code: "USD", name: "US Dollar" }, { code: "MXN", name: "Peso" }], crypto: [] })));
    const user = userEvent.setup();
    renderDetail();

    await user.click(await screen.findByRole("combobox", { name: "Currency" }));
    await user.click(await screen.findByRole("option", { name: /USD/ }));

    expect(await screen.findByRole("status")).toHaveTextContent("1 budget limit in MXN will not count until set again in USD");
  });

  it("still warns about another currency when the limits cannot be loaded", async () => {
    mock(makeGroup("admin", { currency: "MXN" }));
    server.use(
      http.get(`${API_URL}/categories/budgets`, () => new HttpResponse(null, { status: 500 })),
      http.get(`${API_URL}/currencies`, () => HttpResponse.json({ fiat: [{ code: "USD", name: "US Dollar" }], crypto: [] }))
    );
    const user = userEvent.setup();
    renderDetail();

    await user.click(await screen.findByRole("combobox", { name: "Currency" }));
    await user.click(await screen.findByRole("option", { name: /USD/ }));

    expect(await screen.findByRole("status")).toHaveTextContent("Any budget limits in MXN will not count until set again in USD");
  });

  it("keeps an unsaved name when a member is added", async () => {
    mock(makeGroup());
    server.use(
      http.get(`${API_URL}/users/search`, () =>
        HttpResponse.json({
          users: [
            { id: "user-3", username: "sam", nickname: null, displayName: null }
          ]
        })
      ),
      http.post(`${API_URL}/groups/group-1/members`, () =>
        HttpResponse.json({ member: { id: "m2" } })
      )
    );
    const user = userEvent.setup();
    renderDetail();

    const name = await screen.findByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Flat");
    await user.click(screen.getByRole("tab", { name: "Members" }));
    await user.click(screen.getByRole("button", { name: "Add member" }));
    await user.type(screen.getByLabelText("Find app user"), "sam");
    await user.click(
      await within(screen.getByRole("dialog")).findByRole("button", { name: "Add member" })
    );

    await user.click(screen.getByRole("tab", { name: "General" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Name")).toHaveValue("Flat")
    );
  });

  it("returns to the overview after the typed confirmation", async () => {
    const confirm = vi.spyOn(window, "confirm");
    mock(makeGroup());
    let deleted = 0;
    server.use(
      http.delete(`${API_URL}/groups/group-1`, () => {
        deleted += 1;
        return new HttpResponse(null, { status: 204 });
      })
    );
    const user = userEvent.setup();
    renderDetail();

    await user.click(await screen.findByRole("button", { name: "Record actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = within(screen.getByRole("dialog", { name: "Delete group?" }));
    expect(deleted).toBe(0);
    await user.type(dialog.getByLabelText(/Type Roommates to confirm/), "Roommates");
    await user.dblClick(dialog.getByRole("button", { name: "Delete group" }));

    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent(/^\/groups$/)
    );
    expect(deleted).toBe(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("keeps the dialog open on a refusal and archives instead", async () => {
    mock(makeGroup());
    let archived = false;
    server.use(
      http.delete(`${API_URL}/groups/group-1`, () =>
        HttpResponse.json({ message: OTHER_USERS_GROUP_RECORDS_MESSAGE }, { status: 409 })
      ),
      http.post(`${API_URL}/groups/group-1/archive`, () => {
        archived = true;
        return HttpResponse.json({ group: makeGroup("admin", { isArchived: true }) });
      })
    );
    const user = userEvent.setup();
    renderDetail();

    await user.click(await screen.findByRole("button", { name: "Record actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = within(screen.getByRole("dialog", { name: "Delete group?" }));
    await user.type(dialog.getByLabelText(/Type Roommates to confirm/), "Roommates");
    await user.click(dialog.getByRole("button", { name: "Delete group" }));

    expect(await dialog.findByRole("alert")).toHaveTextContent(OTHER_USERS_GROUP_RECORDS_MESSAGE);
    expect(dialog.queryByRole("button", { name: "Delete group" })).not.toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Cancel" })).toBeEnabled();
    await user.click(dialog.getByRole("button", { name: "Archive instead" }));

    await waitFor(() => expect(archived).toBe(true));
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent(/^\/groups$/)
    );
  });
});

describe("GroupDetailPage unsaved category forms", () => {
  async function openCategories(user: ReturnType<typeof userEvent.setup>, categories: { name: string }[]) {
    mock(makeGroup());
    server.use(
      http.get(`${API_URL}/categories`, ({ request }) => {
        const searched = decodeURIComponent(request.url).includes("zzz");
        return HttpResponse.json({ categories: searched ? [] : categories });
      })
    );
    const router = createTestRouter(["/groups", "/groups/group-1?tab=categories"]);
    renderWithProviders(
      <>
        <Link to="/groups">Elsewhere</Link>
        <Routes>
          <Route path="/groups" element={<LocationProbe />} />
          <Route path="/groups/:id" element={<GroupDetailPage />} />
        </Routes>
      </>,
      { withAuth: true, router }
    );
    await screen.findByText("Group categories");
    return router;
  }

  const rent = { id: "cat-1", groupId: "group-1", name: "Rent", type: "expense", color: "#176b52", isArchived: false };
  const unloadPrevented = () => {
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    return unload.defaultPrevented;
  };

  it("asks before leaving an edited category card, and not once it is cancelled", async () => {
    const user = userEvent.setup();
    await openCategories(user, [rent]);
    await user.click(await screen.findByRole("button", { name: /^Rent/ }));
    await user.type(screen.getByLabelText("Name"), " more");
    expect(unloadPrevented()).toBe(true);

    await user.click(screen.getByRole("link", { name: "Elsewhere" }));
    expect(screen.getByRole("dialog", { name: "Discard unsaved changes?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Rent more");

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(unloadPrevented()).toBe(false);
    await user.click(screen.getByRole("link", { name: "Elsewhere" }));
    expect(screen.getByTestId("location")).toHaveTextContent("/groups");
  });

  it("asks before leaving a filled create form, and not once it is closed", async () => {
    const user = userEvent.setup();
    const router = await openCategories(user, []);
    await user.click(screen.getByRole("button", { name: "Add category" }));
    await user.type(screen.getByLabelText("Name"), "Food");
    expect(unloadPrevented()).toBe(true);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(unloadPrevented()).toBe(false);

    await user.click(screen.getByRole("button", { name: "Add category" }));
    expect(screen.getByLabelText("Name")).toHaveValue("");
    await user.type(screen.getByLabelText("Name"), "Food");
    await act(() => router.navigate(-1));
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.getByTestId("location")).toHaveTextContent("/groups");
  });

  const editRent = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole("button", { name: /^Rent/ }));
    await user.type(screen.getByLabelText("Name"), " more");
  };

  it("keeps an edited card and a new category across tab switches, still guarded", async () => {
    const user = userEvent.setup();
    const router = await openCategories(user, [rent]);
    await editRent(user);
    await user.click(screen.getByRole("tab", { name: "General" }));
    expect(unloadPrevented()).toBe(true);
    await user.click(screen.getByRole("tab", { name: "Categories" }));
    expect(await screen.findByDisplayValue("Rent more")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add category" }));
    await user.type(within(screen.getByRole("dialog")).getByLabelText("Name"), "Food");
    await act(() => router.navigate("/groups/group-1?tab=general", { replace: true }));
    await act(() => router.navigate("/groups/group-1?tab=categories", { replace: true }));
    expect(within(await screen.findByRole("dialog")).getByLabelText("Name")).toHaveValue("Food");
  });

  it("asks once when the group form and a category form are both dirty, and says the rename is lost", async () => {
    const user = userEvent.setup();
    await openCategories(user, [rent]);
    server.use(http.put(`${API_URL}/categories/cat-1`, () => new Promise<never>(() => {})));
    await user.click(screen.getByRole("tab", { name: "General" }));
    await user.type(await screen.findByLabelText("Name"), " 2");
    await user.click(screen.getByRole("tab", { name: "Categories" }));
    await editRent(user);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await user.click(screen.getByRole("link", { name: "Elsewhere" }));

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog")).toHaveTextContent("Your edits will be lost.");
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.getByTestId("location")).toHaveTextContent("/groups");
  });

  it("stops asking while a search hides the edited card", async () => {
    const user = userEvent.setup();
    await openCategories(user, [rent]);
    await editRent(user);
    await user.type(screen.getByRole("searchbox"), "zzz{Enter}");
    await screen.findByText("No group categories found.");
    expect(unloadPrevented()).toBe(false);
  });
});
