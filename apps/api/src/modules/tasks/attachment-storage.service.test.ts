import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachmentStorageService } from "./attachment-storage.service.js";

let storageDir: string;

beforeEach(async () => {
  storageDir = await mkdtemp(path.join(process.cwd(), ".attachment-test-"));
  vi.stubEnv("STORAGE_DIR", storageDir);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(storageDir, { recursive: true, force: true });
});

describe("attachment storage", () => {
  it("writes and reads binary content and treats identical upload retries as idempotent", async () => {
    const original = Buffer.from([0, 1, 2, 255]);
    await attachmentStorageService.save("org/project/task/file.bin", original);
    await attachmentStorageService.save("org/project/task/file.bin", original);

    await expect(attachmentStorageService.read("org/project/task/file.bin")).resolves.toEqual(original);
  });

  it("rejects traversal keys and reports missing file content", async () => {
    await expect(attachmentStorageService.read("../outside")).rejects.toMatchObject({ statusCode: 500 });
    await expect(attachmentStorageService.read("org/project/task/missing")).rejects.toMatchObject({
      statusCode: 404
    });
  });

  it("removes uploaded content idempotently and lists storage keys", async () => {
    await attachmentStorageService.save("org/project/task/file.bin", Buffer.from("data"));
    await expect(attachmentStorageService.listStorageKeys()).resolves.toEqual([
      "org/project/task/file.bin"
    ]);

    await attachmentStorageService.remove("org/project/task/file.bin");
    await attachmentStorageService.remove("org/project/task/file.bin");

    await expect(attachmentStorageService.listStorageKeys()).resolves.toEqual([]);
  });
});
