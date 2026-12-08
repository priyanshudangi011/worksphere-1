import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { closeDomainQueue } from "./jobs/domain-queue.js";
import { startDomainWorker } from "./jobs/domain-worker.js";

dotenv.config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });

const worker = await startDomainWorker();

async function shutdown() {
  await worker.close();
  await closeDomainQueue();
  process.exit(0);
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
