import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loginSession, registerWithSession } from "../helpers/sessionCookies.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

let app: Express;
let prisma: typeof import("../../db/prisma.js").prisma;

const uniqueId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const register = (email: string) =>
  request(app).post("/auth/register").send({ name: "Case User", email, password: "longenoughPassword" });

describe("case-insensitive email uniqueness", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
  }, 120_000);

  afterAll(async () => {
    await stopTestDatabase();
  });

  it("lets exactly one of two concurrent case-variant registrations win", async () => {
    const local = `race-${uniqueId()}`;
    const responses = await Promise.all([
      register(`${local}@Example.com`),
      register(`${local.toUpperCase()}@example.com`)
    ]);

    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.user.count({ where: { email: `${local}@example.com` } })).toBe(1);
  });

  it("stores the normalized email and logs in with any casing", async () => {
    const local = `login-${uniqueId()}`;
    expect((await register(`  ${local}@EXAMPLE.com `)).status).toBe(201);

    const { response } = await loginSession(app, `${local.toUpperCase()}@Example.Com`, "longenoughPassword");

    expect(response.status).toBe(200);
  });

  it("rejects changing an email to a case variant of another user's email", async () => {
    const owner = await registerWithSession(app);
    const other = await registerWithSession(app);

    const response = await request(app)
      .patch("/auth/email")
      .set("Authorization", `Bearer ${other.token}`)
      .send({ email: owner.email.toUpperCase(), currentPassword: other.password });

    expect(response.status).toBe(409);
  });

  it("makes the database itself reject a case-variant duplicate", async () => {
    const local = `db-${uniqueId()}`;
    await prisma.user.create({
      data: { name: "A", email: `${local}@example.com`, username: `user_${uniqueId().replace(/\W/g, "").slice(0, 12)}`, passwordHash: "x" }
    });

    await expect(
      prisma.user.create({
        data: { name: "B", email: `${local.toUpperCase()}@example.com`, username: `user_${uniqueId().replace(/\W/g, "").slice(0, 12)}x`, passwordHash: "x" }
      })
    ).rejects.toMatchObject({ code: "P2002" });
  });
});
