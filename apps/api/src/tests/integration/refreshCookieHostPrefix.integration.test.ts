import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker. Runs the API as an HTTPS deployment, so nothing that loads config/env.js may be imported statically.
const host = "__Host-flowledger_dev_refresh_token";
const old = "flowledger_dev_refresh_token";
const password = "longenoughPassword";

let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

type Response = { headers: Record<string, unknown> };
const setCookies = (response: Response) => (response.headers["set-cookie"] ?? []) as string[];
const tokenFrom = (response: Response) =>
  setCookies(response).find((line) => line.startsWith(`${host}=`))!.split(";")[0]!.slice(host.length + 1);
const clearsOld = (response: Response) =>
  setCookies(response).some((line) => line.startsWith(`${old}=;`) && line.includes("Path=/auth") && line.includes("Max-Age=0"));
const refresh = (cookie: string) => request(app).post("/auth/refresh").set("Cookie", cookie);

async function register() {
  const email = `host-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const response = await request(app).post("/auth/register").send({ name: "Host User", email, password });
  return { email, bearer: response.body.token as string, token: tokenFrom(response), response };
}

describe("host-locked refresh cookie (HTTPS)", () => {
  beforeAll(async () => {
    process.env.WEB_APP_URL = "https://app.example.test";
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
  }, 180_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await stopTestDatabase();
  });

  it("sets the __Host- cookie on a new and a rotated session", async () => {
    const session = await register();
    const rotated = await refresh(`${host}=${session.token}`);

    expect(rotated.status).toBe(200);
    for (const response of [session.response, rotated]) {
      const line = setCookies(response).find((cookie) => cookie.startsWith(`${host}=`))!;
      expect(line).toContain("Path=/;");
      expect(line).toContain("Secure");
      expect(line).not.toContain("Domain=");
      expect(clearsOld(response)).toBe(true);
    }
  });

  it("keeps a session held in the older cookie and moves it to the new one", async () => {
    const session = await register();
    const moved = await refresh(`${old}=${session.token}`);

    expect(moved.status).toBe(200);
    expect(clearsOld(moved)).toBe(true);
    expect((await refresh(`${host}=${tokenFrom(moved)}`)).status).toBe(200);
  });

  it("refreshes and logs out with an unrelated malformed cookie present", async () => {
    const session = await register();
    const refreshed = await refresh(`other=%; ${host}=${session.token}`);
    expect(refreshed.status).toBe(200);

    const token = tokenFrom(refreshed);
    const logout = await request(app).post("/auth/logout").set("Cookie", `other=%; ${host}=${token}`);
    expect(logout.status).toBe(204);
    expect((await refresh(`${host}=${token}`)).status).toBe(401);
  });

  it("does not let an older cookie override the __Host- one", async () => {
    const mine = await register();
    const planted = await register();
    const response = await refresh(`${old}=${planted.token}; ${host}=${mine.token}`);

    expect(response.status).toBe(200);
    expect(response.body.user.email).toBe(mine.email);
  });

  it.each([host, old])("revokes the session and clears every name on logout with %s", async (name) => {
    const session = await register();
    const logout = await request(app).post("/auth/logout").set("Cookie", `${name}=${session.token}`);

    expect(setCookies(logout)).toEqual(
      expect.arrayContaining([expect.stringMatching(new RegExp(`^${host}=;.*Max-Age=0`))])
    );
    expect(clearsOld(logout)).toBe(true);
    expect((await refresh(`${host}=${session.token}`)).status).toBe(401);
  });

  it.each([host, old])("keeps the current device through a password and email change with %s", async (name) => {
    const session = await register();
    const auth = { Authorization: `Bearer ${session.bearer}`, Cookie: `${name}=${session.token}` };

    const changed = await request(app)
      .patch("/auth/password")
      .set(auth)
      .send({ currentPassword: password, newPassword: "anotherLongPassword", confirmPassword: "anotherLongPassword" });
    expect(changed.status).toBe(204);

    const email = await request(app)
      .patch("/auth/email")
      .set(auth)
      .send({ email: `moved-${session.email}`, currentPassword: "anotherLongPassword" });
    expect(email.status).toBe(200);

    expect((await refresh(`${name}=${session.token}`)).status).toBe(200);
  });
});
