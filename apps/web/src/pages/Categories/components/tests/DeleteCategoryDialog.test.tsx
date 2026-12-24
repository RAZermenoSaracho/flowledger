import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import type { Category } from "../../../../types/categories.types";
import { DeleteCategoryDialog } from "../DeleteCategoryDialog";

const API_URL = "http://localhost:4000";
const category = { id: "cat-1", name: "Food" } as Category;

function renderDialog(groupId: string | null, total: number) {
  server.use(http.get(`${API_URL}/transactions`, () => HttpResponse.json({ data: [], meta: { total } })));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DeleteCategoryDialog category={{ ...category, groupId }} onConfirm={vi.fn()} onCancel={vi.fn()} />
    </QueryClientProvider>
  );
}

describe("DeleteCategoryDialog", () => {
  it("counts the transactions that use a personal category", async () => {
    renderDialog(null, 2);

    expect(await screen.findByText("2 of your transactions are kept but lose this category.")).toBeInTheDocument();
    expect(screen.queryByText(/every member/)).not.toBeInTheDocument();
  });

  it("says a group category goes for every member", async () => {
    renderDialog("group-1", 1);

    expect(screen.getByText("It is removed for every member of the group.")).toBeInTheDocument();
    expect(
      await screen.findByText("1 of your transactions is kept but loses this category (it stays in the group).")
    ).toBeInTheDocument();
  });
});
