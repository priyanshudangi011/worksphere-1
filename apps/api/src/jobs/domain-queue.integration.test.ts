import { randomUUID } from "node:crypto";
import { createConnection, createServer, type AddressInfo, type Socket } from "node:net";
import { QueueEvents, Worker } from "bullmq";
import { describe, expect, it, vi } from "vitest";
import { closeDomainQueue, domainQueueName, getDomainQueue, redisConnectionOptions } from "./domain-queue.js";

const redisUrl = process.env.REDIS_INTEGRATION_TEST_URL;

describe.skipIf(!redisUrl)("BullMQ on disposable Redis", () => {
  it("recovers queued work after a Redis network outage and worker replacement", async () => {
    const url = new URL(redisUrl!);
    if (url.protocol !== "redis:" || url.hostname !== "127.0.0.1" || url.pathname !== "/15") {
      throw new Error("Use a disposable loopback Redis server with database 15.");
    }
    let offline = false;
    let refused = 0;
    const upstreamPort = Number(url.port || 6379);
    const sockets = new Set<Socket>();
    const proxy = createServer(client => {
      if (offline) {
        refused += 1;
        client.destroy();
        return;
      }
      const upstream = createConnection({ host: url.hostname, port: upstreamPort });
      sockets.add(client);
      sockets.add(upstream);
      client.on("error", () => upstream.destroy());
      upstream.on("error", () => client.destroy());
      client.on("close", () => { sockets.delete(client); upstream.destroy(); });
      upstream.on("close", () => { sockets.delete(upstream); client.destroy(); });
      client.pipe(upstream).pipe(client);
    });
    await new Promise<void>((resolve, reject) => proxy.once("error", reject).listen(0, "127.0.0.1", resolve));
    url.port = String((proxy.address() as AddressInfo).port);
    vi.stubEnv("REDIS_URL", url.toString());
    const queue = getDomainQueue();
    const connection = redisConnectionOptions();
    const events = new QueueEvents(domainQueueName, { connection });
    const ignoreExpectedConnectionError = () => {};
    queue.on("error", ignoreExpectedConnectionError);
    events.on("error", ignoreExpectedConnectionError);
    let worker: Worker | undefined;

    try {
      await events.waitUntilReady();
      const initialProcessor = vi.fn(async () => "initial");
      worker = new Worker(domainQueueName, initialProcessor, { connection });
      const initial = await queue.add("outbox.dispatch", { type: "outbox.dispatch" }, { jobId: randomUUID() });
      await expect(initial.waitUntilFinished(events, 5000)).resolves.toBe("initial");
      await worker.close();
      worker = undefined;

      const jobId = randomUUID();
      const payload = { type: "outbox.dispatch" } as const;
      const queued = await queue.add("outbox.dispatch", payload, { jobId });
      await queue.add("outbox.dispatch", payload, { jobId });
      expect(await queued.getState()).toBe("waiting");

      const replacementProcessor = vi.fn()
        .mockRejectedValueOnce(new Error("Synthetic transient dependency failure"))
        .mockResolvedValue("recovered");
      offline = true;
      for (const socket of sockets) {
        socket.destroy();
      }
      worker = new Worker(domainQueueName, replacementProcessor, { connection });
      worker.on("error", ignoreExpectedConnectionError);
      await expect.poll(() => refused, { timeout: 4_000 }).toBeGreaterThan(0);
      expect(replacementProcessor).not.toHaveBeenCalled();
      offline = false;
      await expect(queued.waitUntilFinished(events, 7000)).resolves.toBe("recovered");
      expect(replacementProcessor).toHaveBeenCalledTimes(2);
      expect((await queue.getJob(jobId))?.attemptsMade).toBe(2);
    } finally {
      offline = false;
      await worker?.close();
      await events.close();
      await closeDomainQueue();
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise<void>(resolve => proxy.close(() => resolve()));
      vi.unstubAllEnvs();
    }
  }, 15_000);
});
