import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./db/prisma.js";
import { createSyncfyAutoSyncScheduler } from "./modules/accounts/providers/syncfy/syncfyAutoSyncScheduler.js";
import { startPushDispatchScheduler } from "./modules/push/pushDispatchScheduler.js";

const server = app.listen(env.API_PORT, "127.0.0.1", () => {
  console.log(`FlowLedger API listening on 127.0.0.1:${env.API_PORT}`);
});
const syncfyAutoSyncScheduler = createSyncfyAutoSyncScheduler();
syncfyAutoSyncScheduler.start();
const stopPushDispatchScheduler = startPushDispatchScheduler();

async function shutdown() {
  syncfyAutoSyncScheduler.stop();
  stopPushDispatchScheduler();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
