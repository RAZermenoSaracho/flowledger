const RESERVED = new Set(["true", "all"]);
const HOST_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** Throws when `host` is not a bare hostname, optionally with Vite's leading-dot subdomain form. */
function assertHost(host: string): void {
  const name = host.startsWith(".") ? host.slice(1) : host;
  if (
    (host.startsWith(".") && name.split(".").length < 2) || RESERVED.has(name) ||
    name.length === 0 || name.length > 253 || !name.split(".").every((label) => HOST_LABEL.test(label))
  ) {
    throw new Error(`Invalid WEB_ALLOWED_HOSTS entry "${host}": use a bare hostname such as app.example.com or .example.com`);
  }
}

/**
 * Parses the comma-separated `WEB_ALLOWED_HOSTS` value into Vite `allowedHosts` entries.
 * Entries are trimmed, lowercased and deduplicated; empty entries are dropped, so an unset or
 * blank value yields `[]` (Vite then accepts only localhost and IP hosts). Never returns `true`.
 * @throws Error naming the entry when it is a wildcard, carries a scheme, path, port or userinfo,
 * contains whitespace, is a single-label leading-dot suffix, or is not a valid hostname.
 */
export function parseAllowedHosts(raw?: string): string[] {
  const hosts = (raw ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
  hosts.forEach(assertHost);
  return [...new Set(hosts)];
}
