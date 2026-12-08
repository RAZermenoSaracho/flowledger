import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import type { Group } from "../../../../types/groups.types";
import { useGroupManagement } from "../../hooks/useGroupManagement";
import { GroupMembersSection } from "../GroupMembersSection";

const API_URL = "http://localhost:4000";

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
        userId: "user-2",
        role: "member",
        user: { id: "user-2", username: "jane", nickname: null, displayName: "Jane" },
        createdAt: "2024-01-01T00:00:00.000Z",
        updatedAt: "2024-01-01T00:00:00.000Z"
      }
    ],
    categories: [],
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides
  };
}

function Harness({ group, canManageActive }: { group: Group; canManageActive: boolean }) {
  const management = useGroupManagement({ selectedGroupId: group.id });
  return (
    <GroupMembersSection
      group={group}
      canManageActive={canManageActive}
      currentUserId="user-1"
      management={management}
    />
  );
}

function renderSection(group: Group, canManageActive = true) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <Harness group={group} canManageActive={canManageActive} />
    </QueryClientProvider>
  );
}

describe("GroupMembersSection", () => {
  it("renders each member by public identity and role, never an email", () => {
    renderSection(makeGroup());
    expect(screen.getByText("Jane (@jane)")).toBeInTheDocument();
    expect(screen.getByText("Member")).toBeInTheDocument();
    expect(screen.queryByText(/@example\.com/)).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("falls back to @username when the member shares no display name", () => {
    const group = makeGroup();
    group.members[0]!.user.displayName = null;
    renderSection(group);
    expect(screen.getByText("@jane")).toBeInTheDocument();
  });

  const sam = { id: "user-3", username: "sam", nickname: null, displayName: "Sam" };

  async function openAddModal(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("button", { name: "Add member" }));
    return screen.getByRole("dialog");
  }

  it("hides the Add member button when the viewer cannot manage the group", () => {
    renderSection(makeGroup(), false);
    expect(screen.queryByRole("button", { name: "Add member" })).not.toBeInTheDocument();
  });

  it("opens the Add member modal from the + button and asks for three characters", async () => {
    const user = userEvent.setup();
    renderSection(makeGroup());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const dialog = await openAddModal(user);
    await user.type(within(dialog).getByLabelText("Find app user"), "sa");

    expect(within(dialog).getByText("Type at least 3 characters to search.")).toBeInTheDocument();
  });

  it("searches app users, adds one and closes the modal", async () => {
    server.use(
      http.get(`${API_URL}/users/search`, () => HttpResponse.json({ users: [sam] })),
      http.post(`${API_URL}/groups/group-1/members`, () =>
        HttpResponse.json({
          member: {
            id: "m2",
            groupId: "group-1",
            userId: "user-3",
            role: "member",
            user: sam,
            createdAt: "2024-01-01T00:00:00.000Z",
            updatedAt: "2024-01-01T00:00:00.000Z"
          }
        })
      )
    );
    const user = userEvent.setup();
    renderSection(makeGroup());

    const dialog = await openAddModal(user);
    await user.type(within(dialog).getByLabelText("Find app user"), "sam");
    await waitFor(() => expect(within(dialog).getByText("Sam (@sam)")).toBeInTheDocument());
    await user.click(within(dialog).getByRole("button", { name: "Add member" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps the modal open and shows the error when adding fails", async () => {
    server.use(
      http.get(`${API_URL}/users/search`, () => HttpResponse.json({ users: [sam] })),
      http.post(`${API_URL}/groups/group-1/members`, () =>
        HttpResponse.json({ message: "Already a member." }, { status: 409 })
      )
    );
    const user = userEvent.setup();
    renderSection(makeGroup());

    const dialog = await openAddModal(user);
    await user.type(within(dialog).getByLabelText("Find app user"), "sam");
    await user.click(await within(dialog).findByRole("button", { name: "Add member" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Already a member.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("closes the modal with Cancel", async () => {
    const user = userEvent.setup();
    renderSection(makeGroup());

    const dialog = await openAddModal(user);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes the modal on Escape", async () => {
    const user = userEvent.setup();
    renderSection(makeGroup());

    const dialog = await openAddModal(user);
    fireEvent(dialog, new Event("cancel", { cancelable: true }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows 'No app users found.' when the search returns nothing", async () => {
    server.use(http.get(`${API_URL}/users/search`, () => HttpResponse.json({ users: [] })));
    const user = userEvent.setup();
    renderSection(makeGroup());

    const dialog = await openAddModal(user);
    await user.type(within(dialog).getByLabelText("Find app user"), "nobody");

    await waitFor(() => expect(within(dialog).getByText("No app users found.")).toBeInTheDocument());
  });

  describe("search", () => {
    function twoMembers() {
      const group = makeGroup();
      group.members.push({
        ...group.members[0]!,
        id: "m3",
        userId: "user-4",
        role: "admin",
        user: { id: "user-4", username: "bob", nickname: null, displayName: "Bob" }
      });
      return group;
    }

    it("narrows the list by name", async () => {
      const user = userEvent.setup();
      renderSection(twoMembers());

      await user.type(screen.getByPlaceholderText("Search members"), "bob{Enter}");

      await waitFor(() => expect(screen.queryByText("Jane (@jane)")).not.toBeInTheDocument());
      expect(screen.getByText("Bob (@bob)")).toBeInTheDocument();
    });

    it("shows an empty message when nothing matches", async () => {
      const user = userEvent.setup();
      renderSection(twoMembers());

      await user.type(screen.getByPlaceholderText("Search members"), "zzz{Enter}");

      expect(await screen.findByText("No members match your search.")).toBeInTheDocument();
    });
  });

  async function openMenu(user: ReturnType<typeof userEvent.setup>, name = "Jane (@jane)") {
    await user.click(screen.getByRole("button", { name: `Actions for ${name}` }));
  }

  it("lets an admin promote a member from the row menu", async () => {
    let body: unknown;
    server.use(
      http.patch(`${API_URL}/groups/group-1/members/user-2`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ member: { id: "m1", role: "admin" } });
      })
    );
    const user = userEvent.setup();
    renderSection(makeGroup());

    await openMenu(user);
    expect(screen.getByRole("menuitem", { name: "Remove member" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Make member" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Make admin" }));

    await waitFor(() => expect(body).toEqual({ role: "admin" }));
  });

  it("offers Make member for an admin and shows the last-admin refusal", async () => {
    server.use(
      http.patch(`${API_URL}/groups/group-1/members/user-2`, () =>
        HttpResponse.json({ message: "A group needs at least one admin." }, { status: 409 })
      )
    );
    const group = makeGroup();
    group.members[0]!.role = "admin";
    const user = userEvent.setup();
    renderSection(group);

    expect(screen.getByText("Admin")).toBeInTheDocument();
    await openMenu(user);
    expect(screen.queryByRole("menuitem", { name: "Make admin" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Make member" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("A group needs at least one admin.");
  });

  it("offers no Remove member on the viewer's own row", async () => {
    const group = makeGroup();
    group.members.push({
      ...group.members[0]!,
      id: "m0",
      userId: "user-1",
      role: "admin",
      user: { id: "user-1", username: "me", nickname: null, displayName: "Me" }
    });
    const user = userEvent.setup();
    renderSection(group);

    await openMenu(user, "Me (@me)");
    expect(screen.getByRole("menuitem", { name: "Make member" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Remove member" })).not.toBeInTheDocument();
  });

  it("removes a member only after confirmation", async () => {
    let removed = false;
    server.use(
      http.delete(`${API_URL}/groups/group-1/members/user-2`, () => {
        removed = true;
        return new HttpResponse(null, { status: 204 });
      })
    );
    const user = userEvent.setup();
    renderSection(makeGroup());

    await openMenu(user);
    await user.click(screen.getByRole("menuitem", { name: "Remove member" }));
    expect(screen.getByText("Remove Jane (@jane) from Roommates?")).toBeInTheDocument();
    expect(removed).toBe(false);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove member" }));

    await waitFor(() => expect(removed).toBe(true));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("shows the server message when removing a member is refused", async () => {
    server.use(
      http.delete(`${API_URL}/groups/group-1/members/user-2`, () =>
        HttpResponse.json({ message: "A group needs at least one admin." }, { status: 409 })
      )
    );
    const user = userEvent.setup();
    renderSection(makeGroup());

    await openMenu(user);
    await user.click(screen.getByRole("menuitem", { name: "Remove member" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove member" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("A group needs at least one admin.");
  });

  it("shows the newest error when a remove is refused after a role change was refused", async () => {
    server.use(
      http.patch(`${API_URL}/groups/group-1/members/user-2`, () =>
        HttpResponse.json({ message: "Role refused." }, { status: 409 })
      ),
      http.delete(`${API_URL}/groups/group-1/members/user-2`, () =>
        HttpResponse.json({ message: "Remove refused." }, { status: 409 })
      )
    );
    const user = userEvent.setup();
    renderSection(makeGroup());

    await openMenu(user);
    await user.click(screen.getByRole("menuitem", { name: "Make admin" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Role refused.");
    await openMenu(user);
    await user.click(screen.getByRole("menuitem", { name: "Remove member" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove member" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Remove refused."));
  });

  it("hides the row menus when the viewer cannot manage the group", () => {
    renderSection(makeGroup(), false);
    expect(screen.queryByRole("button", { name: /^Actions for/ })).not.toBeInTheDocument();
  });
});
