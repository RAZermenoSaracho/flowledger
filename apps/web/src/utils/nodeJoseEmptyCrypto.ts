import type { Plugin } from "vite";

const EMPTY_MODULE_ID = "\0node-jose-empty-crypto";

/**
 * Vite plugin that gives node-jose (used by the Syncfy widget) a `crypto` module with no exports.
 * node-jose declares `"browser": { "crypto": false }`, but Rollup's CommonJS interop wraps that
 * replacement in a namespace with a `default` key, so node-jose mistakes it for Node's crypto and
 * calls `getHashes` on it. An export-less module makes it fall back to WebCrypto and its forge
 * implementation, as in its own browser build. Imports of `crypto` from other packages are untouched.
 */
export function nodeJoseEmptyCrypto(): Plugin {
  return {
    name: "node-jose-empty-crypto",
    enforce: "pre",
    resolveId(id, importer) {
      return id === "crypto" && importer?.includes("/node_modules/node-jose/")
        ? EMPTY_MODULE_ID
        : null;
    },
    load(id) {
      return id === EMPTY_MODULE_ID ? "export {};" : null;
    }
  };
}
