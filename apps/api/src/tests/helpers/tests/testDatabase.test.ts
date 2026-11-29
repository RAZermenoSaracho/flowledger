import { describe, expect, it } from "vitest";
import {
  SelfRemovingPostgreSqlContainer,
  TEST_DATABASE_MAX_LIFETIME_SECONDS
} from "../testDatabase.js";

type Inspectable = {
  hostConfig: { AutoRemove?: boolean };
  createOpts: { Entrypoint?: string[] };
};

describe("SelfRemovingPostgreSqlContainer", () => {
  it("lets Docker remove the container on exit and caps its lifetime", () => {
    const c = new SelfRemovingPostgreSqlContainer(
      "postgres:16-alpine"
    ) as unknown as Inspectable;

    expect(c.hostConfig.AutoRemove).toBe(true);
    expect(c.createOpts.Entrypoint).toEqual([
      "timeout",
      "-s",
      "INT",
      String(TEST_DATABASE_MAX_LIFETIME_SECONDS),
      "docker-entrypoint.sh",
      "postgres"
    ]);
  });
});
