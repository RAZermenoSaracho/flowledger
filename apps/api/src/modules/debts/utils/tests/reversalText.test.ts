import { describe, expect, it } from "vitest";
import { reversalOutcomeText } from "../reversalText.js";

describe("reversalOutcomeText", () => {
  it("states each outcome in plain words without ids", () => {
    expect(reversalOutcomeText("removed", null)).toBe("Your transaction for this settlement was removed.");
    expect(reversalOutcomeText("already_deleted", null)).toContain("had already been deleted");
    expect(reversalOutcomeText("not_applicable", null)).toContain("no transactions");
    expect(reversalOutcomeText(null, null)).toBe("");
  });

  it("explains why a kept transaction was kept and what to do", () => {
    const text = reversalOutcomeText("kept", "modified_after_consent");
    expect(text).toContain("edited after you agreed to remove it");
    expect(text).toContain("Delete or adjust it yourself");
    expect(reversalOutcomeText("kept", "not_consented")).toContain("you chose to keep it");
  });
});
