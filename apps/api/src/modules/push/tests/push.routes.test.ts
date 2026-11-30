import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../../../tests/helpers/authTestUser.js";
import {
  startTestDatabase,
  stopTestDatabase
} from "../../../tests/helpers/testDatabase.js";

let app: Express;
let prisma: typeof import("../../../db/prisma.js").prisma;

const subscription = (endpoint: string) => ({
  endpoint,
  keys: { p256dh: "p256dh-key", auth: "auth-key" },
  userAgent: "test"
});

describe("/push routes", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../../app.js"));
    ({ prisma } = await import("../../../db/prisma.js"));
  }, 120_000);

  afterAll(async () => {
    await stopTestDatabase();
  });

  it("requires authentication", async () => {
    expect((await request(app).get("/push/config")).status).toBe(401);
    expect((await request(app).post("/push/subscriptions").send({})).status).toBe(401);
  });

  it("reports push disabled when VAPID is not configured", async () => {
    const { token } = await createAuthedUser(app);

    const response = await request(app).get("/push/config").set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ enabled: false });
  });

  it("rejects an invalid subscription body", async () => {
    const { token } = await createAuthedUser(app);

    const response = await request(app)
      .post("/push/subscriptions")
      .set("Authorization", `Bearer ${token}`)
      .send({ endpoint: "not-a-url" });

    expect(response.status).toBe(400);
  });

  it("subscribes idempotently and unsubscribes", async () => {
    const { token, user } = await createAuthedUser(app);
    const endpoint = "https://push.example.com/send/idem";

    for (let i = 0; i < 2; i += 1) {
      const res = await request(app)
        .post("/push/subscriptions")
        .set("Authorization", `Bearer ${token}`)
        .send(subscription(endpoint));
      expect(res.status).toBe(201);
    }
    expect(await prisma.pushSubscription.count({ where: { userId: user.id } })).toBe(1);

    const del = await request(app)
      .delete("/push/subscriptions")
      .set("Authorization", `Bearer ${token}`)
      .send({ endpoint });
    expect(del.status).toBe(204);
    expect(await prisma.pushSubscription.count({ where: { userId: user.id } })).toBe(0);
  });

  it("cannot delete another user's subscription, and the response matches an unknown endpoint", async () => {
    const owner = await createAuthedUser(app);
    const other = await createAuthedUser(app);
    const endpoint = "https://push.example.com/send/owned";
    await request(app)
      .post("/push/subscriptions")
      .set("Authorization", `Bearer ${owner.token}`)
      .send(subscription(endpoint));

    const foreign = await request(app)
      .delete("/push/subscriptions")
      .set("Authorization", `Bearer ${other.token}`)
      .send({ endpoint });
    const unknown = await request(app)
      .delete("/push/subscriptions")
      .set("Authorization", `Bearer ${other.token}`)
      .send({ endpoint: "https://push.example.com/send/unknown" });

    expect(foreign.status).toBe(unknown.status);
    expect(await prisma.pushSubscription.count({ where: { userId: owner.user.id, endpoint } })).toBe(1);
  });

  it("re-binds an endpoint to the user who subscribes last", async () => {
    const first = await createAuthedUser(app);
    const second = await createAuthedUser(app);
    const endpoint = "https://push.example.com/send/shared-browser";

    for (const { token } of [first, second]) {
      await request(app)
        .post("/push/subscriptions")
        .set("Authorization", `Bearer ${token}`)
        .send(subscription(endpoint));
    }

    const row = await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint } });
    expect(row.userId).toBe(second.user.id);
    expect(await prisma.pushSubscription.count({ where: { endpoint } })).toBe(1);
  });
});
