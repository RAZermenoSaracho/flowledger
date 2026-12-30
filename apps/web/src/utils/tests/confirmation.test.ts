import { describe, expect, it } from "vitest";
import { ApiError } from "../../services/api.client";
import { confirmationOf } from "../confirmation";

describe("confirmationOf", () => {
  it("reads only a confirmation_required refusal", () => {
    const body = { code: "confirmation_required", consequences: [], confirm: "abc" };
    expect(confirmationOf(new ApiError("Confirm", body, 409))).toEqual({ consequences: [], confirm: "abc" });
    expect(confirmationOf(new ApiError("Please retry", { message: "Please retry" }, 409))).toBeNull();
    expect(confirmationOf(new Error("offline"))).toBeNull();
    expect(confirmationOf(null)).toBeNull();
  });
});
