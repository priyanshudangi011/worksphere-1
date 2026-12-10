import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockS3Send } = vi.hoisted(() => ({ mockS3Send: vi.fn() }));

vi.mock("@aws-sdk/client-s3", () => {
  class MockCommand {
    constructor(public input: unknown) {}
  }

  return {
    DeleteObjectCommand: MockCommand,
    GetObjectCommand: MockCommand,
    ListObjectsV2Command: MockCommand,
    PutObjectCommand: MockCommand,
    S3Client: class {
      send(command: unknown) {
        return mockS3Send(command);
      }
    }
  };
});

import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand
} from "@aws-sdk/client-s3";
import { attachmentStorageService } from "./attachment-storage.service.js";

let storageDir: string;

beforeEach(async () => {
  mockS3Send.mockReset();
  storageDir = await mkdtemp(path.join(process.cwd(), ".attachment-test-"));
  vi.stubEnv("STORAGE_DIR", storageDir);
  vi.stubEnv("STORAGE_DRIVER", "local");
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

  it("uses a prefixed S3 bucket for attachment operations and paginates orphan scans", async () => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    vi.stubEnv("AWS_REGION", "us-east-1");
    vi.stubEnv("S3_BUCKET", "worksphere-attachments");
    vi.stubEnv("S3_PREFIX", "/production/files/");
    const data = Buffer.from([0, 1, 2, 255]);
    mockS3Send
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ Body: { transformToByteArray: async () => data } })
      .mockResolvedValueOnce({
        Contents: [{ Key: "production/files/org/first.bin" }],
        IsTruncated: true,
        NextContinuationToken: "page-2"
      })
      .mockResolvedValueOnce({
        Contents: [
          { Key: "production/files/" },
          { Key: "production/files/org/second.bin" },
          { Key: "other-prefix/org/ignored.bin" }
        ],
        IsTruncated: false
      })
      .mockResolvedValueOnce({});

    await attachmentStorageService.save("org/first.bin", data);
    await expect(attachmentStorageService.read("org/first.bin")).resolves.toEqual(data);
    await expect(attachmentStorageService.listStorageKeys()).resolves.toEqual([
      "org/first.bin",
      "org/second.bin"
    ]);
    await attachmentStorageService.remove("org/first.bin");

    expect(mockS3Send.mock.calls[0][0]).toBeInstanceOf(PutObjectCommand);
    expect(mockS3Send.mock.calls[1][0]).toBeInstanceOf(GetObjectCommand);
    expect(mockS3Send.mock.calls[2][0]).toBeInstanceOf(ListObjectsV2Command);
    expect(mockS3Send.mock.calls[3][0]).toBeInstanceOf(ListObjectsV2Command);
    expect(mockS3Send.mock.calls[4][0]).toBeInstanceOf(DeleteObjectCommand);
    expect(mockS3Send.mock.calls[0][0]).toMatchObject({
      input: {
        Bucket: "worksphere-attachments",
        Key: "production/files/org/first.bin",
        IfNoneMatch: "*"
      }
    });
    expect(mockS3Send.mock.calls[3][0]).toMatchObject({
      input: {
        Bucket: "worksphere-attachments",
        Prefix: "production/files/",
        ContinuationToken: "page-2"
      }
    });
  });

  it("keeps duplicate S3 uploads idempotent and rejects conflicting content", async () => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    vi.stubEnv("AWS_REGION", "us-east-1");
    vi.stubEnv("S3_BUCKET", "worksphere-attachments");
    const original = Buffer.from("original");
    const preconditionFailure = Object.assign(new Error("Already exists"), {
      name: "PreconditionFailed",
      $metadata: { httpStatusCode: 412 }
    });

    mockS3Send
      .mockRejectedValueOnce(preconditionFailure)
      .mockResolvedValueOnce({ Body: { transformToByteArray: async () => original } })
      .mockRejectedValueOnce(preconditionFailure)
      .mockResolvedValueOnce({ Body: { transformToByteArray: async () => original } });

    await expect(attachmentStorageService.save("org/file.bin", original)).resolves.toBeUndefined();
    await expect(attachmentStorageService.save("org/file.bin", Buffer.from("different"))).rejects
      .toMatchObject({ statusCode: 409 });
  });

  it("maps missing S3 attachment objects to a not-found error", async () => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    vi.stubEnv("AWS_REGION", "us-east-1");
    vi.stubEnv("S3_BUCKET", "worksphere-attachments");
    mockS3Send.mockRejectedValueOnce(
      Object.assign(new Error("Missing"), { name: "NoSuchKey" })
    );

    await expect(attachmentStorageService.read("org/missing.bin")).rejects.toMatchObject({
      statusCode: 404,
      message: "Attachment content not found."
    });
  });

  it("requires a bucket and region when S3 storage is enabled", async () => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    vi.stubEnv("AWS_REGION", "");
    vi.stubEnv("S3_BUCKET", "");

    await expect(attachmentStorageService.listStorageKeys()).rejects.toMatchObject({
      statusCode: 500,
      message: "S3_BUCKET and AWS_REGION are required for S3 attachment storage."
    });
  });
});
