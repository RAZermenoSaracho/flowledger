import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import type { Group } from "../../../../types/groups.types";
import { DeleteGroupDialog } from "../DeleteGroupDialog";

const API_URL = "http://localhost:4000";
const group = { id: "group-1", name: "Trip", members: [{}, {}] } as Group;

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DeleteGroupDialog group={group} onConfirm={vi.fn()} onCancel={vi.fn()} />
    </QueryClientProvider>
  );
}

describe("DeleteGroupDialog", () => {
  it.each([
    ["income", 0],
    ["expense", 1]
  ])("with only %s categories shows %i settlement request warnings", async (type, shown) => {
    server.use(
      http.get(`${API_URL}/categories`, () => HttpResponse.json({ categories: [{ type }] })),
      http.get(`${API_URL}/transactions`, () => HttpResponse.json({ data: [], meta: { total: 0 } }))
    );
    renderDialog();

    await screen.findByText("1 group category is deleted.");
    expect(screen.queryAllByText(/the recipient has to reject it before you can send a new one/)).toHaveLength(shown);
  });

  it("counts members, all categories and the viewer's own transactions", async () => {
    server.use(
      http.get(`${API_URL}/categories`, () => HttpResponse.json({ categories: [{}, {}, {}] })),
      http.get(`${API_URL}/transactions`, () => HttpResponse.json({ data: [], meta: { total: 4 } }))
    );
    renderDialog();

    expect(screen.getByText("2 members (including you) lose access to the group.")).toBeInTheDocument();
    expect(await screen.findByText("3 group categories are deleted.")).toBeInTheDocument();
    expect(
      await screen.findByText("4 of your transactions are kept but lose their group and group category.")
    ).toBeInTheDocument();
  });

  it("states the consequences without numbers, still deletable, when the counts fail", async () => {
    server.use(
      http.get(`${API_URL}/categories`, () => new HttpResponse(null, { status: 500 })),
      http.get(`${API_URL}/transactions`, () => new HttpResponse(null, { status: 500 }))
    );
    renderDialog();

    expect(await screen.findByText("The group's categories are deleted.")).toBeInTheDocument();
    expect(
      screen.getByText("Your transactions in this group are kept but lose their group and group category.")
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Type Trip to confirm/)).toBeEnabled();
  });
});
