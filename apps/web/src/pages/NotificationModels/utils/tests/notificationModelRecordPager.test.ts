import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { notificationPage } from "../../../../tests/mocks/handlers";
import { server } from "../../../../tests/mocks/server";
import { notificationModelRecordPager } from "../notificationModelRecordPager";

describe("notificationModelRecordPager", () => {
  it("reads a window of the user's models", async () => {
    server.use(
      http.get("http://localhost:4000/notification-models", () => HttpResponse.json(notificationPage([{ id: "nm-3" }], 7)))
    );
    const config = notificationModelRecordPager("nm-1");

    expect(config.path("nm-3")).toBe("/notification-models/nm-3");
    expect(await config.fetchWindow!({ view: "notification-models", limit: 2 }, 2, 12)).toEqual({
      ids: ["nm-3"],
      total: 7
    });
  });
});
