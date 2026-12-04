import { describe, expect, it } from "vitest";
import { indexQaUsers } from "../qaUsers";

describe("indexQaUsers", () => {
  it("maps a configured viewer named alice to the viewer actor key", () => {
    expect(indexQaUsers([{ id: "viewer-id", username: "alice" }], "alice")).toEqual({ viewer: "viewer-id" });
  });

  it("maps QA users to their scenario actor keys", () => {
    expect(indexQaUsers([
      { id: "bob-id", username: "ui_qa_bob" },
      { id: "carol-id", username: "ui_qa_carol" }
    ], "alice")).toEqual({ bob: "bob-id", carol: "carol-id" });
  });

  it("ignores unrelated users", () => {
    expect(indexQaUsers([
      { id: "other-id", username: "other" },
      { id: "embedded-id", username: "other_ui_qa_bob" },
      { id: "unconfigured-id", username: "viewer" }
    ], "alice")).toEqual({});
  });
});
