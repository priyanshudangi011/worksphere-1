import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { closeDomainQueue } from "./jobs/domain-queue.js";
import { startDomainWorker } from "./jobs/domain-worker.js";
import { startAnalyticsWorker } from "./jobs/analytics-queue.js";

dotenv.config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });

const worker = await startDomainWorker();
const analyticsWorker = startAnalyticsWorker();

async function shutdown() {
  await Promise.all([worker.close(), analyticsWorker.close()]);
  await closeDomainQueue();
  process.exit(0);
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
