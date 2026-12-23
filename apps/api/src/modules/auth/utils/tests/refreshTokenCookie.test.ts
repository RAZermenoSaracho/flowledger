import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../../../../config/env.js";
import {
  buildSessionCookies,
  clearPresenceCookie,
  clearSessionCookies,
  readRefreshTokenCookie,
  refreshTokenCookieName,
  secureAttribute,
  sessionPresenceCookieName
} from "../refreshTokenCookie.js";

vi.mock("../../../../config/env.js", () => ({
  env: { NODE_ENV: "development", REFRESH_TOKEN_COOKIE_DOMAIN: undefined }
}));

describe("readRefreshTokenCookie", () => {
  it("reads the refresh token cookie value", () => {
    expect(
      readRefreshTokenCookie(`${refreshTokenCookieName}=abc123`)
    ).toBe("abc123");
  });

  it("finds it among other cookies and URI-decodes the value", () => {
    expect(
      readRefreshTokenCookie(`garbage; b=2; ${refreshTokenCookieName}=a%20b`)
    ).toBe("a b");
    expect(readRefreshTokenCookie(undefined)).toBeUndefined();
  });

  it("returns undefined when the cookie is absent", () => {
    expect(readRefreshTokenCookie("other=1")).toBeUndefined();
  });
});

const future = () => new Date(Date.now() + 60_000);

describe("buildSessionCookies", () => {
  beforeEach(() => {
    Object.assign(env, { NODE_ENV: "development", REFRESH_TOKEN_COOKIE_DOMAIN: undefined });
  });

  it("returns the refresh cookie (HttpOnly, SameSite=Strict, /auth) and the presence cookie", () => {
    const cookies = buildSessionCookies({ token: "token-value", expiresAt: future(), persistent: true });

    expect(cookies).toHaveLength(2);
    const [refresh, presence] = cookies;
    expect(refresh).toContain(`${refreshTokenCookieName}=token-value`);
    expect(refresh).toContain("HttpOnly");
    expect(refresh).toContain("SameSite=Strict");
    expect(refresh).toContain("Path=/auth");
    expect(presence).toContain(`${sessionPresenceCookieName}=1`);
    expect(presence).toContain("SameSite=Lax");
    expect(presence).toContain("Path=/");
    expect(presence).not.toContain("Path=/auth");
  });

  it("puts no token material in the presence cookie", () => {
    const [, presence] = buildSessionCookies({ token: "secret-token-value", expiresAt: future(), persistent: true });

    expect(presence).not.toContain("secret-token-value");
    expect(presence?.startsWith(`${sessionPresenceCookieName}=1;`)).toBe(true);
  });

  it("sets Max-Age on both cookies when persistent", () => {
    const cookies = buildSessionCookies({ token: "t", expiresAt: future(), persistent: true });

    for (const cookie of cookies) {
      expect(cookie).toMatch(/Max-Age=(59|60)(;|$)/);
    }
  });

  it("floors Max-Age at 0 for a past expiry", () => {
    const [refresh] = buildSessionCookies({
      token: "t",
      expiresAt: new Date(Date.now() - 60_000),
      persistent: true
    });
    expect(refresh).toContain("Max-Age=0");
  });

  it("omits Max-Age on both cookies when not persistent", () => {
    const cookies = buildSessionCookies({ token: "t", expiresAt: future(), persistent: false });

    expect(cookies).toHaveLength(2);
    for (const cookie of cookies) {
      expect(cookie).not.toContain("Max-Age");
    }
  });

  it("omits Domain/Secure outside production with no configured domain", () => {
    for (const cookie of buildSessionCookies({ token: "t", expiresAt: future(), persistent: true })) {
      expect(cookie).not.toContain("Domain=");
      expect(cookie).not.toContain("Secure");
    }
  });

  it("keeps the refresh cookie host-only, scopes presence to the domain, and expires the old domain copy", () => {
    Object.assign(env, { REFRESH_TOKEN_COOKIE_DOMAIN: ".example.com" });
    const cookies = buildSessionCookies({ token: "t", expiresAt: future(), persistent: true });

    expect(cookies).toHaveLength(3);
    const [refresh, presence, clearOld] = cookies;
    expect(refresh).toContain(`${refreshTokenCookieName}=t`);
    expect(refresh).not.toContain("Domain=");
    expect(presence).toContain("Domain=.example.com");
    expect(clearOld).toContain(`${refreshTokenCookieName}=;`);
    expect(clearOld).toContain("Path=/auth");
    expect(clearOld).toContain("Max-Age=0");
    expect(clearOld).toContain("Domain=.example.com");
  });

  it("keeps the same attributes for browser-session cookies, with no Max-Age on the live ones", () => {
    Object.assign(env, { REFRESH_TOKEN_COOKIE_DOMAIN: ".example.com" });
    const [refresh, presence] = buildSessionCookies({ token: "t", expiresAt: future(), persistent: false });

    expect(refresh).not.toContain("Domain=");
    expect(refresh).not.toContain("Max-Age");
    expect(presence).toContain("Domain=.example.com");
    expect(presence).not.toContain("Max-Age");
  });

  it("adds Secure to both cookies in production", () => {
    Object.assign(env, { NODE_ENV: "production" });
    for (const cookie of buildSessionCookies({ token: "t", expiresAt: future(), persistent: true })) {
      expect(cookie).toContain("Secure");
    }
  });
});

describe("clearSessionCookies", () => {
  beforeEach(() => {
    Object.assign(env, { NODE_ENV: "development", REFRESH_TOKEN_COOKIE_DOMAIN: undefined });
  });

  it("clears both cookies with Max-Age=0", () => {
    const [refresh, presence] = clearSessionCookies();

    expect(refresh).toContain(`${refreshTokenCookieName}=;`);
    expect(refresh).toContain("Path=/auth");
    expect(refresh).toContain("Max-Age=0");
    expect(presence).toContain(`${sessionPresenceCookieName}=;`);
    expect(presence).toContain("Path=/");
    expect(presence).toContain("Max-Age=0");
  });

  it("clears the host-only refresh cookie, the presence cookie and the old domain copy", () => {
    Object.assign(env, { NODE_ENV: "production", REFRESH_TOKEN_COOKIE_DOMAIN: ".example.com" });
    const [refresh, presence, clearOld] = clearSessionCookies();

    expect(refresh).not.toContain("Domain=");
    expect(presence).toContain("Domain=.example.com");
    expect(clearOld).toContain("Domain=.example.com");
    for (const cookie of [refresh, presence, clearOld]) {
      expect(cookie).toContain("Max-Age=0");
      expect(cookie).toContain("Secure");
    }
  });
});

describe("secureAttribute", () => {
  beforeEach(() => {
    Object.assign(env, { NODE_ENV: "development", WEB_APP_URL: "http://localhost:5173" });
  });

  it("is off for a local HTTP deployment", () => {
    expect(secureAttribute()).toEqual([]);
  });

  it("is on for HTTPS outside production, and in production", () => {
    Object.assign(env, { WEB_APP_URL: "https://staging.example.com" });
    expect(secureAttribute()).toEqual(["Secure"]);

    Object.assign(env, { NODE_ENV: "production", WEB_APP_URL: "http://localhost:5173" });
    expect(secureAttribute()).toEqual(["Secure"]);
  });
});

describe("clearPresenceCookie", () => {
  it("expires the presence cookie with its domain and never names the refresh cookie", () => {
    Object.assign(env, { NODE_ENV: "production", REFRESH_TOKEN_COOKIE_DOMAIN: ".example.com" });
    const cookie = clearPresenceCookie();

    expect(cookie).toContain(`${sessionPresenceCookieName}=;`);
    expect(cookie).toContain("Max-Age=0");
    expect(cookie).toContain("Domain=.example.com");
    expect(cookie).not.toContain(refreshTokenCookieName);
  });
});

describe("cookie names", () => {
  async function namesFor(nodeEnv: string) {
    vi.resetModules();
    vi.doMock("../../../../config/env.js", () => ({
      env: { NODE_ENV: nodeEnv, REFRESH_TOKEN_COOKIE_DOMAIN: undefined }
    }));
    return import("../refreshTokenCookie.js");
  }

  it("uses the production names, host-locking the refresh cookie", async () => {
    const mod = await namesFor("production");
    expect(mod.refreshTokenCookieName).toBe("__Host-flowledger_refresh_token");
    expect(mod.sessionPresenceCookieName).toBe("flowledger_session");
    const [refresh, presence] = mod.clearSessionCookies();
    expect(refresh).toContain("flowledger_refresh_token=;");
    expect(presence).toContain("flowledger_session=;");
    expect(refresh).toContain("Secure");
  });

  it("uses the dev names outside production", async () => {
    const mod = await namesFor("test");
    expect(mod.refreshTokenCookieName).toBe("flowledger_dev_refresh_token");
    expect(mod.sessionPresenceCookieName).toBe("flowledger_dev_session");
  });
});

describe("host-locked refresh cookie on HTTPS", () => {
  const host = "__Host-flowledger_dev_refresh_token";
  const old = "flowledger_dev_refresh_token";

  async function load(domain?: string) {
    vi.resetModules();
    vi.doMock("../../../../config/env.js", () => ({
      env: { NODE_ENV: "test", WEB_APP_URL: "https://app.example.com", REFRESH_TOKEN_COOKIE_DOMAIN: domain }
    }));
    return import("../refreshTokenCookie.js");
  }

  const expired = (name: string, path: string) =>
    expect.stringMatching(new RegExp(`^${name}=;.*Path=${path};.*Max-Age=0`));

  it("sets the __Host- cookie with Path=/ and no Domain, and expires the unprefixed one", async () => {
    const mod = await load();
    const [refresh, presence, old1, ...rest] = mod.buildSessionCookies({ token: "t", expiresAt: future(), persistent: true });

    expect(mod.refreshTokenCookieName).toBe(host);
    expect(refresh?.split("; ")).toEqual(
      expect.arrayContaining([`${host}=t`, "HttpOnly", "SameSite=Strict", "Path=/", "Secure"])
    );
    expect(refresh).not.toContain("Domain=");
    expect(presence).toContain("flowledger_dev_session=1");
    expect(old1).toEqual(expired(old, "/auth"));
    expect(old1).not.toContain("Domain=");
    expect(rest).toEqual([]);
  });

  it("clears the new name and both older copies on logout", async () => {
    const mod = await load(".example.com");
    const cookies = mod.clearSessionCookies();

    expect(cookies).toContainEqual(expired(host, "/"));
    const olds = cookies.filter((cookie) => cookie.startsWith(`${old}=;`));
    expect(olds).toHaveLength(2);
    expect(olds.filter((cookie) => cookie.includes("Domain=.example.com"))).toHaveLength(1);
    for (const cookie of olds) expect(cookie).toEqual(expired(old, "/auth"));
  });

  it("reads the __Host- cookie over an unprefixed one, in either order", async () => {
    const mod = await load();

    expect(mod.readRefreshTokenCookie(`${old}=planted; ${host}=real`)).toBe("real");
    expect(mod.readRefreshTokenCookie(`${host}=real; ${old}=planted`)).toBe("real");
  });

  it("matches cookie names exactly, ignoring only spaces and tabs around them", async () => {
    const mod = await load();
    const lookalike = `\u00a0${host}=other`;

    expect(mod.readRefreshTokenCookie(`${host}=real; ${lookalike}`)).toBe("real");
    expect(mod.readRefreshTokenCookie(lookalike)).toBeUndefined();
    expect(mod.readRefreshTokenCookie(`a=1;\t ${host} =real\t`)).toBe("real");
  });

  it("ignores malformed encoding in other cookies and treats it as absent in its own", async () => {
    const mod = await load();

    expect(mod.readRefreshTokenCookie(`other=%; ${host}=real`)).toBe("real");
    expect(mod.readRefreshTokenCookie(`${host}=%; ${old}=legacy`)).toBe("legacy");
    expect(mod.readRefreshTokenCookie(`${host}=%`)).toBeUndefined();
  });

  it("falls back to the unprefixed cookie when there is no __Host- one", async () => {
    const mod = await load();

    expect(mod.readRefreshTokenCookie(`${old}=legacy`)).toBe("legacy");
  });
});
