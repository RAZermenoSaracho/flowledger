import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, delay, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "../mocks/server";
import {
  API_URL,
  renderAt,
  next,
  heading,
  open,
  resetRecordNavigation
} from "../utils/recordNavigationFixtures";

beforeEach(resetRecordNavigation);

describe("record actions on a record reached through the pager", () => {
  /** Opens Checking from the list, steps to Savings and opens its actions menu. */
  async function menuOfNext(actor: ReturnType<typeof userEvent.setup>, list: string, link: RegExp, second: string) {
    await open(actor, link);
    await screen.findByText("1 of 2");
    await actor.click(next());
    await heading(second);
    await actor.click(screen.getByRole("button", { name: "Record actions" }));
  }

  it.each([
    ["account", "/accounts", /^Checking/, "Savings", "acc-b", "accounts"],
    ["group", "/groups", /Home/, "Trip", "g-2", "groups"]
  ])("returns to the list after deleting that %s", async (kind, list, link, second, id, path) => {
    server.use(http.delete(`${API_URL}/${path}/${id}`, () => new HttpResponse(null, { status: 204 })));
    const actor = renderAt(list);
    await menuOfNext(actor, list, link, second);
    await actor.click(screen.getByRole("menuitem", { name: "Delete" }));
    await actor.type(within(screen.getByRole("dialog", { name: `Delete ${kind}?` })).getByRole("textbox"), second);
    await actor.click(screen.getByRole("button", { name: `Delete ${kind}` }));

    expect(await screen.findByRole("link", { name: link })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Record navigation" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: `Delete ${kind}?` })).not.toBeInTheDocument();

    await actor.click(screen.getByRole("button", { name: "History back" }));
    await delay(50);
    expect(screen.queryByRole("heading", { level: 1, name: second })).not.toBeInTheDocument();
  });
});

type Actor = ReturnType<typeof userEvent.setup>;

/** Holds the mutation at `method path` until the returned release is called, then lets it succeed. */
function holdMutation(method: "post" | "delete", path: string) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  server.use(
    http[method](`${API_URL}${path}`, async () => {
      await released;
      return method === "delete" ? new HttpResponse(null, { status: 204 }) : HttpResponse.json({});
    })
  );
  return () => release();
}

const menu = async (actor: Actor, item: string) => {
  await actor.click(screen.getByRole("button", { name: "Record actions" }));
  await actor.click(screen.getByRole("menuitem", { name: item }));
};

const typedDelete = (kind: string, name: string) => async (actor: Actor) => {
  await menu(actor, "Delete");
  await actor.type(within(screen.getByRole("dialog", { name: `Delete ${kind}?` })).getByRole("textbox"), name);
  await actor.click(screen.getByRole("button", { name: `Delete ${kind}` }));
};

const lateActions = [
  {
    label: "a group delete", list: "/groups", link: /Home/, second: "Trip", method: "delete", path: "/groups/g-1",
    refetched: "/groups/g-2", away: "Accounts", act: typedDelete("group", "Home")
  },
  {
    label: "a group archive", list: "/groups", link: /Home/, second: "Trip", method: "post", path: "/groups/g-1/archive",
    refetched: "/groups/g-2", away: "Accounts", act: (actor: Actor) => menu(actor, "Archive")
  },
  {
    label: "a group archive instead of delete", list: "/groups", link: /Home/, second: "Trip", method: "post",
    path: "/groups/g-1/archive", refetched: "/groups/g-2", away: "Accounts",
    act: async (actor: Actor) => {
      await menu(actor, "Delete");
      await actor.click(screen.getByRole("button", { name: "Archive instead" }));
    }
  },
  {
    label: "leaving a group", list: "/groups", link: /Home/, second: "Trip", method: "delete",
    path: "/groups/g-1/members/user-1", refetched: "/groups/g-2", away: "Accounts",
    act: async (actor: Actor) => {
      await menu(actor, "Leave group");
      await actor.click(screen.getByRole("button", { name: "Leave group" }));
    }
  },
  {
    label: "an account delete", list: "/accounts", link: /^Checking/, second: "Savings", method: "delete",
    path: "/accounts/acc-a", refetched: "/accounts", away: "Groups", act: typedDelete("account", "Checking")
  },
  {
    label: "a transaction delete", list: "/transactions", link: /Alpha/, second: "Bravo", method: "delete",
    path: "/transactions/alpha", refetched: "/accounts", away: "Accounts",
    act: async (actor: Actor) => {
      await menu(actor, "Delete");
      await actor.click(screen.getByRole("button", { name: "Delete transaction" }));
    }
  },
  {
    label: "a notification model delete", list: "/notification-models", link: /Plata/, second: "Nu", method: "delete",
    path: "/notification-models/nm-1", refetched: "/notification-models/nm-2", away: "Accounts",
    act: async (actor: Actor) => {
      vi.spyOn(window, "confirm").mockReturnValue(true);
      await menu(actor, "Delete");
    }
  },
  {
    label: "a shared expense delete", list: "/debts?tab=sharedExpenses", link: /Dinner/, second: "Taxi",
    method: "delete", path: "/shared-expenses/se-1", refetched: "", away: "Accounts",
    act: async (actor: Actor) => {
      await menu(actor, "Delete shared expense");
      const dialog = screen.getByRole("dialog", { name: "Delete shared expense?" });
      await actor.type(within(dialog).getByRole("textbox"), "Dinner");
      await actor.click(within(dialog).getByRole("button", { name: "Delete shared expense" }));
    }
  }
] as const;

describe("an action that finishes after its record was left", () => {
  /** Opens the first record of the list and starts its action, without letting the server answer. */
  async function start(action: (typeof lateActions)[number]) {
    const release = holdMutation(action.method, action.path);
    const actor = renderAt(action.list);
    await open(actor, action.link);
    await screen.findByText(/^1 of /);
    await delay(100);
    await action.act(actor);
    return { actor, release };
  }

  const gets: string[] = [];
  const record = ({ request }: { request: Request }) => {
    if (request.method === "GET") gets.push(new URL(request.url).pathname);
  };
  beforeEach(() => {
    gets.length = 0;
    server.events.on("request:start", record);
    return () => server.events.removeListener("request:start", record);
  });

  it.each(lateActions)("stays on the next record and keeps its edit after $label", async (action) => {
    const { actor, release } = await start(action);
    await actor.click(next());
    await heading(new RegExp(`^${action.second}`));
    const field = await screen.findByLabelText(/^(Name|Title)$/);
    await actor.type(field, " edited");
    gets.length = 0;

    release();
    await delay(200);

    expect(screen.getByLabelText(/^(Name|Title)$/)).toHaveValue(`${action.second} edited`);
    expect(screen.getByText(/^2 of /)).toBeInTheDocument();
    if (action.refetched) expect(gets).toContain(action.refetched);
  });

  it.each(lateActions)("does not move a user who used a menu link during $label", async (action) => {
    const { actor, release } = await start(action);
    await actor.click(screen.getAllByRole("link", { name: action.away })[0]!);
    await heading(action.away).catch(() => screen.findByRole("heading", { name: action.away }));

    release();
    await delay(200);

    expect(screen.getByRole("heading", { name: action.away })).toBeInTheDocument();
  });

  it.each(lateActions)("does not move a user who went Back during $label", async (action) => {
    const { actor, release } = await start(action);
    await actor.click(screen.getByRole("button", { name: "History back" }));
    await screen.findByRole("link", { name: action.link });
    await actor.click(screen.getAllByRole("link", { name: action.away })[0]!);

    release();
    await delay(200);

    expect(screen.getByRole("heading", { name: action.away })).toBeInTheDocument();
  });
});
