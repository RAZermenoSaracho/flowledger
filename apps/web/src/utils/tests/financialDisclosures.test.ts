import { financialOverviewDisclosureSchema } from "@flowledger/shared";
import { describe, expect, it } from "vitest";
import { DISCLOSURE_TEXT } from "../financialDisclosures";

describe("DISCLOSURE_TEXT", () => {
  it("has a text for every disclosure code", () => {
    for (const code of financialOverviewDisclosureSchema.options) {
      expect(DISCLOSURE_TEXT[code]).toMatch(/\.$/);
    }
  });
});
