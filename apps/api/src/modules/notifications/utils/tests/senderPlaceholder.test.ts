import { describe, expect, it } from "vitest";
import { SENDER_PLACEHOLDER } from "../senderPlaceholder.js";

describe("SENDER_PLACEHOLDER", () => {
  it("is the stored token the read service substitutes", () => {
    expect(SENDER_PLACEHOLDER).toBe("{sender}");
  });
});
