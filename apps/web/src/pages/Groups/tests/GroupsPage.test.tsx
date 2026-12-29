import { screen, waitFor, within } from "@testing-library/react";
import { OTHER_USERS_GROUP_RECORDS_MESSAGE } from "@flowledger/shared";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../tests/utils/renderWithProviders";
import { server } from "../../../tests/mocks/server";
import type { Group } from "../../../types/groups.types";
import { GroupsPage } from "../GroupsPage";

function LocationProbe() {
  return <p data-testid="location">{useLocation().pathname}</p>;
}

function renderOverview(route = "/groups") {
  return renderWithProviders(
    <Routes>
      <Route path="/groups" element={<GroupsPage />} />
      <Route path="/groups/:id" element={<LocationProbe />} />
    </Routes>,
    { withAuth: true, route }
  );
}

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

function makeGroup(overrides: Partial<Group> = {}): Group {
  return {
    id: "group-1",
    name: "Roommates",
    ownerUserId: "user-1",
    isArchived: false,
    members: [
      {
        id: "m1",
        groupId: "group-1",
        userId: "user-1",
        role: "admin",
        user: { id: "user-1", username: "jane", nickname: null, displayName: "Jane" },
        createdAt: "2024-01-01T00:00:00.000Z",
        updatedAt: "2024-01-01T00:00:00.000Z"
      }
    ],
    categories: [],
    summary: { totalIncome: 1000, totalExpenses: 400, balance: 600 },
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides
  };
}

function mockBaseline({
  groups = [] as Group[],
  authed = false
} = {}) {
  server.use(
    http.post(`${API_URL}/auth/refresh`, () =>
      authed
        ? HttpResponse.json({ token: "tok", user: authedUser })
        : new HttpResponse(null, { status: 401 })
    ),
    http.get(`${API_URL}/groups`, () => HttpResponse.json({ groups })),
    http.get(`${API_URL}/groups/:id`, ({ params }) => {
      const group = groups.find((entry) => entry.id === params.id);
      return group
        ? HttpResponse.json({ group })
        : new HttpResponse(null, { status: 404 });
    }),
    http.get(`${API_URL}/categories`, () => HttpResponse.json({ categories: [] }))
  );
}

describe("GroupsPage", () => {
  it("shows groups as cards without any detail beside them", async () => {
    mockBaseline({ groups: [makeGroup()], authed: true });
    renderOverview();

    await waitFor(() => expect(screen.getByText("Roommates")).toBeInTheDocument());
    expect(screen.queryByText("Select a group to view details.")).not.toBeInTheDocument();
    expect(screen.queryByText("Group summary")).not.toBeInTheDocument();
  });

  it("navigates to the group's detail URL when a card is clicked", async () => {
    mockBaseline({ groups: [makeGroup()], authed: true });
    const user = userEvent.setup();
    renderOverview();

    await user.click(await screen.findByText("Roommates"));

    expect(screen.getByTestId("location")).toHaveTextContent("/groups/group-1");
  });

  it("hides archived groups by default and shows them after the chip is removed", async () => {
    server.use(
      http.get(`${API_URL}/groups`, ({ request }) => {
        const where = new URL(request.url).searchParams.get("query") ?? "";
        const hidesArchived = where.includes("isArchived");
        return HttpResponse.json({
          groups: hidesArchived
            ? [makeGroup()]
            : [makeGroup(), makeGroup({ id: "group-2", name: "Old trip", isArchived: true })]
        });
      }),
      http.post(`${API_URL}/auth/refresh`, () => HttpResponse.json({ token: "tok", user: authedUser }))
    );
    const user = userEvent.setup();
    renderOverview();

    await screen.findByText("Roommates");
    expect(screen.queryByText("Old trip")).not.toBeInTheDocument();

    const chip = screen.getByText(/Archived/, { selector: "span, button" });
    expect(chip).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /remove/i }));

    expect(await screen.findByText("Old trip")).toBeInTheDocument();
  });

  it("redirects ?groupId= to /groups/:id", async () => {
    mockBaseline({ groups: [makeGroup()], authed: true });
    renderOverview("/groups?groupId=group-1");

    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent("/groups/group-1")
    );
  });

  it("opens the create-group form via the AddRecordButton", async () => {
    mockBaseline({ groups: [] });
    const user = userEvent.setup();
    renderOverview();

    await waitFor(() => expect(screen.getByText("No groups found.")).toBeInTheDocument());
    await user.click(screen.getAllByRole("button", { name: "Add group" })[0]!);

    expect(screen.getByText("New group")).toBeInTheDocument();
  });

  it("creates a group and opens its detail view", async () => {
    mockBaseline({ groups: [], authed: true });
    server.use(
      http.post(`${API_URL}/groups`, () =>
        HttpResponse.json({ group: makeGroup({ id: "group-9", name: "Trip" }) })
      )
    );
    const user = userEvent.setup();
    renderOverview();

    await waitFor(() => expect(screen.getByText("No groups found.")).toBeInTheDocument());
    await user.click(screen.getAllByRole("button", { name: "Add group" })[0]!);
    await user.type(screen.getByLabelText("Name"), "Trip");
    await user.click(screen.getByRole("button", { name: "Save group" }));

    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent("/groups/group-9")
    );
  });
});

describe("GroupsPage late create", () => {
  it("does not pull the user back when they left while the new group was saving", async () => {
    mockBaseline({ groups: [], authed: true });
    let requests = 0;
    let release = () => {};
    server.use(
      http.post(`${API_URL}/groups`, async () => {
        requests += 1;
        await new Promise<void>((resolve) => (release = resolve));
        return HttpResponse.json({ group: makeGroup({ id: "group-9", name: "Trip" }) }, { status: 200 });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <Link to="/elsewhere">Leave the form</Link>
        <Routes>
          <Route path="/groups" element={<GroupsPage />} />
          <Route path="/groups/:id" element={<p>Opened</p>} />
          <Route path="/elsewhere" element={<p>Elsewhere</p>} />
        </Routes>
      </>,
      { withAuth: true, route: "/groups" }
    );
    await waitFor(() => expect(screen.getByText("No groups found.")).toBeInTheDocument());
    await user.click(screen.getAllByRole("button", { name: "Add group" })[0]!);
    await user.type(screen.getByLabelText("Name"), "Trip");
    await user.click(screen.getByRole("button", { name: "Save group" }));
    await waitFor(() => expect(requests).toBe(1));
    await user.click(screen.getByRole("link", { name: "Leave the form" }));
    release();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByText("Elsewhere")).toBeInTheDocument();
  });
});

describe("GroupsPage card actions", () => {
  const memberOnly = () =>
    makeGroup({
      id: "group-2",
      name: "Trip",
      members: [{ ...makeGroup().members[0]!, role: "member" }]
    });

  async function openMenu(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(
      await screen.findByRole("button", { name: `Actions for ${name}` })
    );
  }

  it("offers admins Archive, Delete and Leave, and other members only Leave, without opening the group", async () => {
    mockBaseline({ groups: [makeGroup(), memberOnly()], authed: true });
    const user = userEvent.setup();
    renderOverview();
    await screen.findByText(/· Admin/);
    const labels = () =>
      screen.getAllByRole("menuitem").map((item) => item.textContent);

    await openMenu(user, "Roommates");
    expect(labels()).toEqual(["Archive", "Delete", "Leave group"]);
    await user.keyboard("{Escape}");
    await openMenu(user, "Trip");
    expect(labels()).toEqual(["Leave group"]);
    expect(screen.queryByTestId("location")).not.toBeInTheDocument();
  });

  it("leaves only after confirmation, shows the refusal, then refreshes the list", async () => {
    let groups = [memberOnly()];
    let refuse = true;
    mockBaseline({ authed: true });
    server.use(
      http.get(`${API_URL}/groups`, () => HttpResponse.json({ groups })),
      http.delete(`${API_URL}/groups/group-2/members/user-1`, () => {
        if (refuse) {
          return HttpResponse.json({ message: "Last admin" }, { status: 409 });
        }
        groups = [];
        return new HttpResponse(null, { status: 204 });
      })
    );
    const user = userEvent.setup();
    renderOverview();

    await openMenu(user, "Trip");
    await user.click(screen.getByRole("menuitem", { name: "Leave group" }));
    const confirm = () =>
      within(screen.getByRole("dialog")).getByRole("button", { name: "Leave group" });
    await user.click(confirm());
    expect(await screen.findByRole("alert")).toHaveTextContent("Last admin");

    refuse = false;
    await user.click(confirm());
    expect(await screen.findByText("No groups found.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  async function openDelete(user: ReturnType<typeof userEvent.setup>, name: string) {
    await openMenu(user, name);
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    return within(screen.getByRole("dialog", { name: "Delete group?" }));
  }

  it("deletes only after the typed name, keeping the dialog open on an error that allows a retry", async () => {
    let groups = [makeGroup()];
    let requests = 0;
    mockBaseline({ authed: true });
    server.use(
      http.get(`${API_URL}/groups`, () => HttpResponse.json({ groups })),
      http.delete(`${API_URL}/groups/group-1`, () => {
        requests += 1;
        if (requests === 1) {
          return HttpResponse.json({ message: "Records changed at the same time. Please retry" }, { status: 409 });
        }
        groups = [];
        return new HttpResponse(null, { status: 204 });
      })
    );
    const confirm = vi.spyOn(window, "confirm");
    const user = userEvent.setup();
    renderOverview();
    await screen.findByText(/· Admin/);

    let dialog = await openDelete(user, "Roommates");
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(requests).toBe(0);

    dialog = await openDelete(user, "Roommates");
    const button = dialog.getByRole("button", { name: "Delete group" });
    await user.type(dialog.getByLabelText(/Type Roommates to confirm/), "roommates{Enter}");
    expect(button).toBeDisabled();
    await user.clear(dialog.getByLabelText(/Type Roommates to confirm/));
    await user.type(dialog.getByLabelText(/Type Roommates to confirm/), "Roommates");
    await user.click(button);
    expect(await dialog.findByRole("alert")).toHaveTextContent("Please retry");

    await user.click(button);
    expect(await screen.findByText("No groups found.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(requests).toBe(2);
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.queryByTestId("location")).not.toBeInTheDocument();
  });

  it("refreshes the list when the group is already gone, keeping the dialog without Delete", async () => {
    let groups = [makeGroup()];
    mockBaseline({ authed: true });
    server.use(
      http.get(`${API_URL}/groups`, () => HttpResponse.json({ groups })),
      http.delete(`${API_URL}/groups/group-1`, () => {
        groups = [];
        return HttpResponse.json({ message: "Group not found" }, { status: 404 });
      })
    );
    const user = userEvent.setup();
    renderOverview();
    await screen.findByText(/· Admin/);

    const dialog = await openDelete(user, "Roommates");
    await user.type(dialog.getByLabelText(/Type Roommates to confirm/), "Roommates");
    await user.click(dialog.getByRole("button", { name: "Delete group" }));

    expect(await screen.findByText("No groups found.")).toBeInTheDocument();
    expect(dialog.getByRole("alert")).toHaveTextContent("Group not found");
    expect(dialog.queryByRole("button", { name: "Delete group" })).not.toBeInTheDocument();
  });

  it("shows the refusal in the dialog, removes deletion and keeps a failed archive open", async () => {
    mockBaseline({ groups: [makeGroup()], authed: true });
    server.use(
      http.delete(`${API_URL}/groups/group-1`, () =>
        HttpResponse.json({ message: OTHER_USERS_GROUP_RECORDS_MESSAGE }, { status: 409 })
      ),
      http.post(`${API_URL}/groups/group-1/archive`, () =>
        HttpResponse.json({ message: "Archive failed" }, { status: 500 })
      )
    );
    const user = userEvent.setup();
    renderOverview();
    await screen.findByText(/· Admin/);

    const dialog = await openDelete(user, "Roommates");
    await user.type(dialog.getByLabelText(/Type Roommates to confirm/), "Roommates");
    await user.click(dialog.getByRole("button", { name: "Delete group" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent(OTHER_USERS_GROUP_RECORDS_MESSAGE);

    await user.click(dialog.getByRole("button", { name: "Archive instead" }));
    expect(await dialog.findByText("Archive failed")).toBeInTheDocument();
    expect(dialog.getByText(OTHER_USERS_GROUP_RECORDS_MESSAGE)).toBeInTheDocument();
    expect(dialog.queryByRole("button", { name: "Delete group" })).not.toBeInTheDocument();
    expect(dialog.queryByLabelText(/to confirm/)).not.toBeInTheDocument();
  });

  it("does not let a pending delete that is cancelled touch another group's dialog", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockBaseline({
      groups: [makeGroup(), makeGroup({ id: "group-2", name: "Trip" })],
      authed: true
    });
    server.use(
      http.delete(`${API_URL}/groups/group-1`, async () => {
        await gate;
        return HttpResponse.json({ message: OTHER_USERS_GROUP_RECORDS_MESSAGE }, { status: 409 });
      })
    );
    const user = userEvent.setup();
    renderOverview();
    await screen.findAllByText(/· Admin/);

    let dialog = await openDelete(user, "Roommates");
    await user.type(dialog.getByLabelText(/Type Roommates to confirm/), "Roommates");
    await user.click(dialog.getByRole("button", { name: "Delete group" }));
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    dialog = await openDelete(user, "Trip");
    await user.type(dialog.getByLabelText(/Type Trip to confirm/), "Trip");
    release();

    // The refusal lands on the group that asked, never in the dialog now open.
    expect(await screen.findByRole("alert")).toHaveTextContent(OTHER_USERS_GROUP_RECORDS_MESSAGE);
    expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Delete group" })).toBeEnabled();
  });
});

describe("GroupsPage leaving several groups", () => {
  it("leaves another group's dialog open when a cancelled leave finishes", async () => {
    let release!: () => void;
    const opened = new Promise<void>((resolve) => {
      release = resolve;
    });
    let finished = false;
    mockBaseline({
      groups: [makeGroup(), makeGroup({ id: "group-2", name: "Trip" })],
      authed: true
    });
    server.use(
      http.delete(`${API_URL}/groups/group-1/members/user-1`, async () => {
        await opened;
        finished = true;
        return new HttpResponse(null, { status: 204 });
      })
    );
    const user = userEvent.setup();
    renderOverview();
    await screen.findAllByText(/· Admin/);
    const openLeave = async (name: string) => {
      await user.click(screen.getByRole("button", { name: `Actions for ${name}` }));
      await user.click(screen.getByRole("menuitem", { name: "Leave group" }));
    };
    const dialog = () => within(screen.getByRole("dialog"));

    await openLeave("Roommates");
    await user.click(dialog().getByRole("button", { name: "Leave group" }));
    await user.click(dialog().getByRole("button", { name: "Cancel" }));
    await openLeave("Trip");

    release();
    await waitFor(() => expect(finished).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(screen.getByRole("dialog")).toHaveTextContent("Leave Trip?");
    expect(dialog().getByRole("button", { name: "Leave group" })).toBeEnabled();
  });
});
