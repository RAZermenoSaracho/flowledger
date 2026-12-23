import { env } from "../../../config/env.js";

const isProduction = env.NODE_ENV === "production";

const unprefixedRefreshName = isProduction
  ? "flowledger_refresh_token"
  : "flowledger_dev_refresh_token";

const hostLocked = secureAttribute().length > 0;

/**
 * Cookie name carrying the opaque refresh token. Differs outside production because environments on sibling subdomains share one cookie domain.
 * On HTTPS it carries the `__Host-` prefix, so browsers refuse a copy planted from a sibling subdomain; plain-HTTP development cannot, because `__Host-` requires `Secure`.
 */
export const refreshTokenCookieName = hostLocked ? `__Host-${unprefixedRefreshName}` : unprefixedRefreshName;

/** Name of the non-secret cookie that tells the landing gateway a session exists, since the refresh cookie is host-only on the API host. */
export const sessionPresenceCookieName = isProduction
  ? "flowledger_session"
  : "flowledger_dev_session";

/** Parses a raw `Cookie` header into a name-to-value map, URI-decoding values. */
export function parseCookies(header: string | undefined) {
  const cookies = new Map<string, string>();

  for (const part of header?.split(";") ?? []) {
    const separatorIndex = part.indexOf("=");
    if (separatorIndex === -1) continue;

    const name = part.slice(0, separatorIndex).trim();
    const value = part.slice(separatorIndex + 1).trim();
    if (name) cookies.set(name, decodeURIComponent(value));
  }

  return cookies;
}

/** Reads the refresh token value out of a raw `Cookie` header, if present. The unprefixed cookie counts only when there is no current one, so it can never override it. */
export function readRefreshTokenCookie(cookieHeader: string | undefined) {
  const cookies = parseCookies(cookieHeader);
  return cookies.get(refreshTokenCookieName) ?? cookies.get(unprefixedRefreshName);
}

/** `Secure` in production and on any deployment served over HTTPS, so staging doesn't depend on `NODE_ENV` for it. */
export function secureAttribute() {
  return env.NODE_ENV === "production" || env.WEB_APP_URL?.startsWith("https://") ? ["Secure"] : [];
}

function domainAttribute() {
  return env.REFRESH_TOKEN_COOKIE_DOMAIN ? [`Domain=${env.REFRESH_TOKEN_COOKIE_DOMAIN}`] : [];
}

function buildCookies(
  refreshTokenValue: string,
  presenceValue: string,
  lifetime: string[]
) {
  const cookies = [
    [
      `${refreshTokenCookieName}=${refreshTokenValue}`,
      "HttpOnly",
      "SameSite=Strict",
      // `__Host-` requires `Path=/`.
      hostLocked ? "Path=/" : "Path=/auth",
      ...lifetime,
      ...secureAttribute()
    ].join("; "),
    [
      `${sessionPresenceCookieName}=${presenceValue}`,
      "HttpOnly",
      "SameSite=Lax",
      "Path=/",
      ...lifetime,
      ...domainAttribute(),
      ...secureAttribute()
    ].join("; ")
  ];

  const expireUnprefixed = (domain: string[]) =>
    [
      `${unprefixedRefreshName}=`,
      "HttpOnly",
      "SameSite=Strict",
      "Path=/auth",
      "Max-Age=0",
      ...domain,
      ...secureAttribute()
    ].join("; ");

  if (hostLocked) cookies.push(expireUnprefixed([]));

  // Browsers from before the refresh cookie became host-only still hold a domain-scoped copy,
  // which a same-named host-only cookie doesn't replace.
  if (env.REFRESH_TOKEN_COOKIE_DOMAIN) cookies.push(expireUnprefixed(domainAttribute()));

  return cookies;
}

/**
 * Builds the `Set-Cookie` values for a session: a host-only refresh token, a presence cookie holding no credential, and expired copies of any older unprefixed or domain-scoped refresh cookie.
 *
 * A persistent session gets a `Max-Age` derived from `expiresAt`; otherwise both are browser-session cookies.
 */
export function buildSessionCookies(refreshToken: {
  token: string;
  expiresAt: Date;
  persistent: boolean;
}) {
  const maxAgeSeconds = Math.max(
    0,
    Math.floor((refreshToken.expiresAt.getTime() - Date.now()) / 1000)
  );

  return buildCookies(
    encodeURIComponent(refreshToken.token),
    "1",
    refreshToken.persistent ? [`Max-Age=${maxAgeSeconds}`] : []
  );
}

/** Builds the `Set-Cookie` values that clear both session cookies. */
export function clearSessionCookies() {
  return buildCookies("", "", ["Max-Age=0"]);
}

/** Builds the `Set-Cookie` value that expires only the presence cookie, leaving the refresh cookie alone. */
export function clearPresenceCookie() {
  return [
    `${sessionPresenceCookieName}=`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
    ...domainAttribute(),
    ...secureAttribute()
  ].join("; ");
}
