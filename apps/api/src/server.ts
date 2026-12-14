import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { validateEnvironment } from "./config/env.js";

dotenv.config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });

const { API_PORT: port } = validateEnvironment();
const { app } = await import("./app.js");
const { prisma } = await import("./db/prisma.js");
const { closeAnalyticsQueue } = await import("./jobs/analytics-queue.js");
const { closeDomainQueue } = await import("./jobs/domain-queue.js");

const server = app.listen(port, () => {
  console.log(`WorkSphere API listening on port ${port}`);
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  // Give ordinary requests time to finish, then close long-lived connections such as SSE.
  const drainDeadline = setTimeout(() => server.closeAllConnections(), 5_000);
  const exitDeadline = setTimeout(() => process.exit(1), 8_000);
  server.close(async (error) => {
    clearTimeout(drainDeadline);
    let exitCode = error ? 1 : 0;
    try {
      await Promise.all([prisma.$disconnect(), closeAnalyticsQueue(), closeDomainQueue()]);
    } catch {
      console.error(JSON.stringify({ event: "api.shutdown_failed" }));
      exitCode = 1;
    } finally {
      clearTimeout(exitDeadline);
      process.exit(exitCode);
    }
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
