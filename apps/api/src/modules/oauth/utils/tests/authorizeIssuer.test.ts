import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { issuerOnAuthorizeErrors } from "../authorizeIssuer.js";
import { issuerUrl } from "../tokens.js";

function run(...args: unknown[]) {
  const redirect = vi.fn();
  const res = { redirect } as unknown as Response;
  issuerOnAuthorizeErrors({} as Request, res, vi.fn());
  (res.redirect as (...a: unknown[]) => void)(...args);
  return redirect.mock.calls[0];
}

describe("issuerOnAuthorizeErrors", () => {
  it("appends iss once to error redirects in both call forms", () => {
    const iss = encodeURIComponent(issuerUrl());
    expect(run(302, "https://a.example/cb?error=invalid_target&state=x")).toEqual([
      302,
      `https://a.example/cb?error=invalid_target&state=x&iss=${iss}`
    ]);
    expect(run("https://a.example/cb?error=e&iss=other")).toEqual(["https://a.example/cb?error=e&iss=other"]);
  });

  it("leaves non-error, relative and status-only redirects untouched", () => {
    expect(run(302, "https://web.example/oauth/authorize?req=1")).toEqual([302, "https://web.example/oauth/authorize?req=1"]);
    expect(run("/x?error=1")).toEqual(["/x?error=1"]);
    expect(run(302)).toEqual([302]);
  });
});
