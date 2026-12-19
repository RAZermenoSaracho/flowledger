import { describe, expect, it } from "vitest";
import { nodeJoseEmptyCrypto } from "../nodeJoseEmptyCrypto";

type Hook<A extends unknown[]> = (this: unknown, ...args: A) => unknown;

function hooks() {
  const plugin = nodeJoseEmptyCrypto();
  return {
    resolveId: plugin.resolveId as Hook<[string, string | undefined]>,
    load: plugin.load as Hook<[string]>
  };
}

describe("nodeJoseEmptyCrypto", () => {
  it("resolves crypto imported by node-jose to an export-less module", () => {
    const { resolveId, load } = hooks();
    const id = resolveId.call({}, "crypto", "/repo/node_modules/node-jose/lib/algorithms/helpers.js");

    expect(id).toEqual(expect.stringContaining("node-jose-empty-crypto"));
    expect(load.call({}, id as string)).toBe("export {};");
  });

  it("leaves crypto imported by any other package alone", () => {
    const { resolveId } = hooks();

    expect(resolveId.call({}, "crypto", "/repo/node_modules/other/index.js")).toBeNull();
    expect(resolveId.call({}, "crypto", undefined)).toBeNull();
  });

  it("leaves other node-jose imports alone", () => {
    const { resolveId, load } = hooks();

    expect(resolveId.call({}, "buffer", "/repo/node_modules/node-jose/lib/index.js")).toBeNull();
    expect(load.call({}, "/repo/src/main.tsx")).toBeNull();
  });
});
