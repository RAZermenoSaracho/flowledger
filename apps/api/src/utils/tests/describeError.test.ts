import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { describeError } from "../describeError.js";
import { HttpError } from "../httpError.js";

describe("describeError", () => {
  it("keeps name, code and frames of a Prisma error but not its message or meta", () => {
    const error = new Prisma.PrismaClientKnownRequestError(
      "Invalid `prisma.user.create()` invocation:\nUnique constraint failed on user alice@example.com",
      { code: "P2002", clientVersion: "x", meta: { target: ["email"], value: "alice@example.com" } }
    );
    const out = JSON.stringify(describeError(error, { route: "POST /auth/register" }));

    expect(out).toContain("P2002");
    expect(out).toContain("PrismaClientKnownRequestError");
    expect(out).toContain("POST /auth/register");
    expect(out).not.toContain("alice@example.com");
    expect(out).not.toContain("Unique constraint");
    expect(out).not.toContain("invocation");
    expect(out).not.toContain("meta");
    expect(describeError(error).frames.length).toBeGreaterThan(0);
    expect(describeError(error).frames.every((line) => /^\s+at /.test(line))).toBe(true);
  });

  it("excludes every line of a multi-line message", () => {
    const error = new Error("line one secret\nline two secret");
    const out = JSON.stringify(describeError(error));
    expect(out).not.toContain("secret");
  });

  it("never keeps a message line shaped like a stack frame", () => {
    const out = JSON.stringify(describeError(new Error("bad\n    at secret (token.js:1:1)")));
    expect(out).not.toContain("secret");
  });

  it("returns no frames when the stack is missing", () => {
    const error = new Error("x");
    error.stack = undefined;
    expect(describeError(error).frames).toEqual([]);
  });

  it("drops an unsafe name or code", () => {
    const error = Object.assign(new Error("x"), { name: "bob@example.com", code: "user bob@example.com" });
    const summary = describeError(error);
    expect(summary.name).toBe("Error");
    expect(summary.code).toBeUndefined();
  });

  it("reports the HTTP status of an HttpError", () => {
    expect(describeError(new HttpError(502, "bad body: token=abc")).status).toBe(502);
  });

  it("handles non-Error values", () => {
    expect(describeError("boom user@x.io")).toEqual({ name: "UnknownError", frames: [] });
  });
});
