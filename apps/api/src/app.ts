import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "./config/env.js";
import { requireAuth } from "./middleware/auth.js";
import { errorHandler } from "./middleware/errorHandler.js";
import {
  accountsRouter,
  providerWebhooksRouter,
  providersRouter
} from "./modules/accounts/accounts.routes.js";
import { apiKeysRouter } from "./modules/apiKeys/apiKeys.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { categoriesRouter } from "./modules/categories/categories.routes.js";
import {
  debtsRouter,
  settlementReversalsRouter,
  settlementsRouter
} from "./modules/debts/debts.routes.js";
import { groupsRouter } from "./modules/groups/groups.routes.js";
import { mcpRouter } from "./modules/mcp/mcp.routes.js";
import {
  createOAuthServerRouter,
  oauthConsentRouter,
  oauthGrantsRouter
} from "./modules/oauth/oauth.routes.js";
import { notificationLibraryRouter, notificationModelsRouter } from "./modules/notificationModels/notificationModels.routes.js";
import { countLiveWorkers } from "./modules/notificationModels/services/read.service.js";
import { asyncHandler } from "./utils/asyncHandler.js";
import { notificationsRouter } from "./modules/notifications/notifications.routes.js";
import { pushRouter } from "./modules/push/push.routes.js";
import { reportsRouter } from "./modules/reports/reports.routes.js";
import { sharedExpensesRouter } from "./modules/shared-expenses/sharedExpenses.routes.js";
import { transactionsRouter } from "./modules/transactions/transactions.routes.js";
import { v1Router } from "./modules/v1/v1.routes.js";
import { usersRouter } from "./modules/users/users.routes.js";
import { currenciesRouter } from "./modules/currencies/currencies.routes.js";
import syncfyRoutes from "./modules/accounts/providers/syncfy/syncfy.routes.js";
import { requestLogFormat } from "./utils/requestLogFormat.js";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.resolve(moduleDir, "../uploads");

/**
 * The configured Express application: all middleware and routes wired, with
 * no side effects (no `listen()`, no scheduler startup). `src/server.ts`
 * boots this for real traffic; tests (`supertest`) drive it directly instead.
 */
export const app = express();

app.set("trust proxy", 1);

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
// Mounted before the app-wide CORS: the SDK handlers set their own open CORS for browser-based MCP clients,
// which the credentialed WEB_APP_URL policy below would otherwise overwrite.
app.use(createOAuthServerRouter());
app.use(cors({ origin: env.WEB_APP_URL, credentials: true }));
app.use(
  express.json({
    limit: "1mb",
    verify: (req, _res, buf) => {
      (req as express.Request).rawBody = Buffer.from(buf);
    }
  })
);
app.use(morgan(requestLogFormat));
app.use("/uploads", express.static(uploadDir));

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get(
  "/health/notification-worker",
  asyncHandler(async (_req, res) => {
    const workers = await countLiveWorkers();
    res.status(workers > 0 ? 200 : 503).json({ workers });
  })
);

app.use("/currencies", currenciesRouter);
app.use("/auth", authRouter);
app.use("/users/me/api-keys", requireAuth, apiKeysRouter);
app.use("/users/me/oauth-grants", requireAuth, oauthGrantsRouter);
app.use("/oauth/authorize", requireAuth, oauthConsentRouter);
app.use("/v1", v1Router);
app.use("/users", requireAuth, usersRouter);
app.use("/accounts", requireAuth, accountsRouter);
app.use("/categories", requireAuth, categoriesRouter);
app.use("/groups", requireAuth, groupsRouter);
app.use("/notification-models", requireAuth, notificationModelsRouter);
app.use("/notification-library", requireAuth, notificationLibraryRouter);
app.use("/notifications", requireAuth, notificationsRouter);
app.use("/push", requireAuth, pushRouter);
app.use("/providers/webhooks", providerWebhooksRouter);
app.use("/providers", requireAuth, providersRouter);
app.use("/debts", requireAuth, debtsRouter);
app.use("/settlements", requireAuth, settlementsRouter);
app.use("/settlement-reversals", requireAuth, settlementReversalsRouter);
app.use("/transactions", requireAuth, transactionsRouter);
app.use("/shared-expenses", requireAuth, sharedExpensesRouter);
app.use("/reports", requireAuth, reportsRouter);
app.use("/syncfy", syncfyRoutes);
app.use("/mcp", mcpRouter);
app.use(errorHandler);
