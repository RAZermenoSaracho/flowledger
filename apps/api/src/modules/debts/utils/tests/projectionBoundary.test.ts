import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const servicesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../services");

describe("settlement projection boundary", () => {
  it("never lets a debts service call withSettlementPrivacy directly, so hidden rows cannot leak", () => {
    const offenders = readdirSync(servicesDir)
      .filter((file) => file.endsWith(".service.ts"))
      .filter((file) => /withSettlementPrivacy\(/.test(readFileSync(path.join(servicesDir, file), "utf8")));
    expect(offenders).toEqual([]);
  });
});
