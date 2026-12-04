import { defineConfig } from "@playwright/test";
import { API_ORIGIN } from "./fixtures/api";

/** Ephemeral preview port, deliberately away from the dev (5173) and preview (5174) ports. */
const PORT = Number(process.env.RESPONSIVE_PORT ?? 4789);

export default defineConfig({
  testDir: ".",
  testMatch: "responsive.spec.ts",
  outputDir: "./test-results",
  workers: 1,
  retries: 0,
  timeout: 45_000,
  reporter: [["list"], ["html", { outputFolder: "./report", open: "never" }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    serviceWorkers: "block",
    screenshot: "only-on-failure"
  },
  webServer: {
    command: `npx vite build --outDir responsive/dist --emptyOutDir && npx vite preview --outDir responsive/dist --host 127.0.0.1 --port ${PORT} --strictPort`,
    cwd: "..",
    url: `http://127.0.0.1:${PORT}/login`,
    timeout: 240_000,
    reuseExistingServer: false,
    env: { VITE_API_URL: API_ORIGIN }
  }
});
