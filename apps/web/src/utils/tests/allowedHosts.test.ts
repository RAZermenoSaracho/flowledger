import { describe, expect, it } from "vitest";
import { parseAllowedHosts } from "../allowedHosts";

describe("parseAllowedHosts", () => {
  it("returns a single host", () => {
    expect(parseAllowedHosts("app.example.com")).toEqual(["app.example.com"]);
  });

  it("returns several hosts, trimmed", () => {
    expect(parseAllowedHosts("app.example.com, dev.example.com")).toEqual(["app.example.com", "dev.example.com"]);
  });

  it("lowercases and dedupes", () => {
    expect(parseAllowedHosts("App.Example.com,app.example.com")).toEqual(["app.example.com"]);
  });

  it.each([undefined, "", "   ", " , ,"])("returns [] for %j", (raw) => {
    expect(parseAllowedHosts(raw)).toEqual([]);
  });

  it("ignores a trailing comma", () => {
    expect(parseAllowedHosts("app.example.com,")).toEqual(["app.example.com"]);
  });

  it("accepts localhost and the leading-dot subdomain form", () => {
    expect(parseAllowedHosts("localhost,.example.com")).toEqual(["localhost", ".example.com"]);
  });

  it.each([
    [".com", "top-level domain suffix"],
    [".dev", "top-level domain suffix"],
    ["*", "wildcard"],
    ["true", "true"],
    ["all", "all"],
    ["*.example.com", "embedded wildcard"],
    ["http://app.example.com", "scheme"],
    ["app.example.com/path", "path"],
    ["app.example.com:5173", "port"],
    ["user@app.example.com", "userinfo"],
    ["app example.com", "inner whitespace"],
    ["-app.example.com", "leading hyphen"],
    ["app-.example.com", "trailing hyphen"],
    ["app..example.com", "empty label"],
    ["app_x.example.com", "underscore"],
    [".", "bare dot"],
    [`${"a".repeat(64)}.example.com`, "label over 63 chars"],
    [Array.from({ length: 64 }, () => "abcd").join("."), "name over 253 chars"]
  ])("rejects %s (%s)", (entry) => {
    expect(() => parseAllowedHosts(`ok.example.com,${entry}`)).toThrow(/Invalid WEB_ALLOWED_HOSTS entry/);
  });
});
