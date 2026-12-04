import { describe, expect, it } from "vitest";
import { assertQaTarget, readQaConfig, type QaConfig } from "../qaTarget";

const env = { QA_BASE_URL: "https://app.example.com/", QA_DB_NAME: "qa_db", QA_VIEWER_USERNAME: "viewer" };
const config: QaConfig = { baseUrl: "https://app.example.com", dbName: "qa_db", viewerUsername: "viewer" };

describe("readQaConfig", () => {
  it("reads and normalizes a complete environment", () => {
    expect(readQaConfig(env)).toEqual(config);
  });

  it.each(Object.keys(env))("fails naming %s when missing", (name) => {
    expect(() => readQaConfig({ ...env, [name]: undefined })).toThrow(name);
  });

  it("lists every missing variable", () => {
    expect(() => readQaConfig({})).toThrow("QA_BASE_URL, QA_DB_NAME, QA_VIEWER_USERNAME");
  });
});

describe("assertQaTarget", () => {
  it("accepts a local database matching QA_DB_NAME", () => {
    expect(assertQaTarget("postgresql://u:pw@localhost:5432/qa_db", config)).toEqual({ host: "localhost", db: "qa_db" });
    expect(assertQaTarget("postgresql://u@127.0.0.1/qa_db", config).host).toBe("127.0.0.1");
  });

  it("refuses a remote host without leaking credentials", () => {
    const call = () => assertQaTarget("postgresql://u:secret@db.example.com/qa_db", config);
    expect(call).toThrow(/db\.example\.com/);
    expect(call).not.toThrow(/secret/);
  });

  it("refuses a database name mismatch", () => {
    expect(() => assertQaTarget("postgresql://u@localhost/other", config)).toThrow(/db=other/);
  });

  it.each([undefined, "", "invalid"])("refuses a missing or invalid DATABASE_URL: %j", (databaseUrl) => {
    expect(() => assertQaTarget(databaseUrl, config)).toThrow(/DATABASE_URL/);
  });

  it.each(["127.0.0.2", "[::1]", "localhost.evil.com"])("refuses host %s", (host) => {
    expect(() => assertQaTarget(`postgresql://u@${host}/qa_db`, config)).toThrow(/Refusing to run/);
  });

  it("refuses a percent-encoded production-looking database name", () => {
    const databaseUrl = "postgresql://u@localhost/qa_%70rod";
    expect(() => assertQaTarget(databaseUrl, config)).toThrow(/db=qa_prod/);
    expect(() => assertQaTarget(databaseUrl, { ...config, dbName: "qa_prod" })).toThrow(/production/);
  });

  it("allows production-like password text and keeps it out of refusal messages", () => {
    const password = "prod@private";
    const credentials = `u:${encodeURIComponent(password)}`;
    expect(assertQaTarget(`postgresql://${credentials}@localhost/qa_db`, config)).toEqual({ host: "localhost", db: "qa_db" });
    for (const target of ["db.example.com/qa_db", "localhost/other", "localhost/qa_prod"]) {
      const call = () => assertQaTarget(`postgresql://${credentials}@${target}`, config);
      expect(call).toThrow(/Refusing to run/);
      try {
        call();
      } catch (error) {
        expect((error as Error).message).not.toContain(password);
        expect((error as Error).message).not.toContain(encodeURIComponent(password));
      }
    }
  });

  it.each(["flowledger_prod", "FlowLedger_PROD_copy"])("refuses production-looking name %s", (dbName) => {
    expect(() => assertQaTarget(`postgresql://u@localhost/${dbName}`, { ...config, dbName })).toThrow(/production/);
  });
});
