import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { transactionRecordPager } from "../transactionRecordPager";

const row = (id: string, categoryId: string) => ({ id, categoryId, category: { name: categoryId } });

describe("transactionRecordPager", () => {
  it("reads a window with the list's query and returns it in grouped display order", async () => {
    let sent: unknown;
    server.use(
      http.get("http://localhost:4000/transactions", ({ request }) => {
        sent = JSON.parse(new URL(request.url).searchParams.get("query")!);
        return HttpResponse.json({ data: [row("a", "rent"), row("b", "food")], meta: { total: 9 } });
      })
    );
    const where = { field: "name", op: "ilike", value: "x" };

    const window = await transactionRecordPager("a").fetchWindow!(
      { view: "transactions", where, groupBy: ["category"], limit: 50 },
      40,
      60
    );

    expect(window).toEqual({ ids: ["b", "a"], serverIds: ["a", "b"], total: 9 });
    expect(sent).toEqual({ where, pagination: { kind: "range", offset: 40, limit: 60 } });
  });
});
