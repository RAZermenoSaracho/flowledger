/** Environment-driven target of the Debts UI QA script. */
export type QaConfig = { baseUrl: string; dbName: string; viewerUsername: string };

const REQUIRED = { baseUrl: "QA_BASE_URL", dbName: "QA_DB_NAME", viewerUsername: "QA_VIEWER_USERNAME" } as const;

/** Reads the QA target from `env`; throws listing every missing or blank variable name. */
export function readQaConfig(env: Record<string, string | undefined>): QaConfig {
  const missing = Object.values(REQUIRED).filter((name) => !env[name]?.trim());
  if (missing.length > 0) throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  return {
    baseUrl: env.QA_BASE_URL!.trim().replace(/\/+$/, ""),
    dbName: env.QA_DB_NAME!.trim(),
    viewerUsername: env.QA_VIEWER_USERNAME!.trim()
  };
}

/**
 * Throws unless `databaseUrl` is on localhost / 127.0.0.1 and names exactly `config.dbName`, and
 * `config.dbName` does not look like production (contains `prod`, case-insensitive).
 * Messages carry only host and database name, never credentials. Returns `{ host, db }` for logging.
 */
export function assertQaTarget(databaseUrl: string | undefined, config: QaConfig): { host: string; db: string } {
  if (/prod/i.test(config.dbName)) throw new Error(`Refusing to run: QA_DB_NAME "${config.dbName}" looks like production`);
  let url: URL;
  try {
    url = new URL(databaseUrl ?? "");
  } catch {
    throw new Error("DATABASE_URL is missing or not a valid URL");
  }
  const db = decodeURIComponent(url.pathname.slice(1));
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || db !== config.dbName) {
    throw new Error(`Refusing to run: host=${url.hostname} db=${db}; need localhost + ${config.dbName}`);
  }
  return { host: url.hostname, db };
}
