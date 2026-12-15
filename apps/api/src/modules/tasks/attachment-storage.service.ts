import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { link, mkdir, readFile, readdir, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { addAbortSignal, Readable } from "node:stream";
import { AppError } from "../../errors/app-error.js";

let s3Client: S3Client | undefined;
let configuredRegion: string | undefined;
const uploadPrefix = ".upload-";
const s3RequestTimeoutMs = 8000;

function getStoragePath(storageKey: string) {
  const root = path.resolve(
    process.env.STORAGE_DIR ?? path.join(process.cwd(), "apps", "api", "uploads")
  );
  const segments = storageKey.split(/[\\/]/);
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new AppError("Invalid attachment storage key.", 500);
  }
  const filePath = path.resolve(root, ...segments);
  if (!filePath.startsWith(`${root}${path.sep}`)) {
    throw new AppError("Invalid attachment storage key.", 500);
  }
  return filePath;
}

function getS3Configuration() {
  const bucket = process.env.S3_BUCKET;
  const region = process.env.AWS_REGION;
  if (!bucket || !region) {
    throw new AppError("S3_BUCKET and AWS_REGION are required for S3 attachment storage.", 500);
  }

  if (!s3Client || configuredRegion !== region) {
    s3Client = new S3Client({ region, maxAttempts: 3, retryMode: "standard" });
    configuredRegion = region;
  }

  const configuredPrefix = (process.env.S3_PREFIX ?? "worksphere").replace(/^\/+|\/+$/g, "");
  const prefix = configuredPrefix ? `${configuredPrefix}/` : "";
  return { bucket, client: s3Client, prefix };
}

function getS3Key(storageKey: string, prefix: string) {
  getStoragePath(storageKey);
  return `${prefix}${storageKey.replace(/\\/g, "/")}`;
}

function isFileSystemError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

function isS3NotFound(error: unknown) {
  return (
    error instanceof Error &&
    (error.name === "NoSuchKey" ||
      ("$metadata" in error &&
        typeof error.$metadata === "object" &&
        error.$metadata !== null &&
        "httpStatusCode" in error.$metadata &&
        error.$metadata.httpStatusCode === 404))
  );
}

function isS3PreconditionFailure(error: unknown) {
  return (
    error instanceof Error &&
    (error.name === "PreconditionFailed" ||
      error.name === "ConditionalRequestConflict" ||
      ("$metadata" in error &&
        typeof error.$metadata === "object" &&
        error.$metadata !== null &&
        "httpStatusCode" in error.$metadata &&
        error.$metadata.httpStatusCode === 412))
  );
}

async function readS3Object(storageKey: string) {
  const { bucket, client, prefix } = getS3Configuration();
  const abortSignal = AbortSignal.timeout(s3RequestTimeoutMs);
  try {
    const response = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: getS3Key(storageKey, prefix) }),
      { abortSignal }
    );
    if (!response.Body) {
      throw new AppError("Attachment content is empty.", 500);
    }
    if (response.Body instanceof Readable) {
      addAbortSignal(abortSignal, response.Body);
    }
    return Buffer.from(await response.Body.transformToByteArray());
  } catch (error) {
    if (isS3NotFound(error)) {
      throw new AppError("Attachment content not found.", 404);
    }
    throw error;
  }
}

export const attachmentStorageService = {
  async listStorageKeys() {
    if (process.env.STORAGE_DRIVER === "s3") {
      const { bucket, client, prefix } = getS3Configuration();
      const keys: string[] = [];
      let continuationToken: string | undefined;

      do {
        const response = await client.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: prefix,
            ContinuationToken: continuationToken
          }),
          { abortSignal: AbortSignal.timeout(s3RequestTimeoutMs) }
        );
        for (const object of response.Contents ?? []) {
          if (object.Key?.startsWith(prefix) && object.Key.length > prefix.length) {
            keys.push(object.Key.slice(prefix.length));
          }
        }
        continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
      } while (continuationToken);

      return keys;
    }

    if (process.env.STORAGE_DRIVER && process.env.STORAGE_DRIVER !== "local") {
      throw new AppError("STORAGE_DRIVER must be either local or s3.", 500);
    }

    const root = path.resolve(
      process.env.STORAGE_DIR ?? path.join(process.cwd(), "apps", "api", "uploads")
    );
    const files: string[] = [];

    async function visit(directory: string): Promise<void> {
      let entries;
      try {
        entries = await readdir(directory, { withFileTypes: true });
      } catch (error) {
        if (isFileSystemError(error) && error.code === "ENOENT" && directory === root) {
          return;
        }
        throw error;
      }

      for (const entry of entries) {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          await visit(entryPath);
        } else if (entry.isFile()) {
          if (entry.name.startsWith(uploadPrefix)) {
            try {
              if (Date.now() - (await stat(entryPath)).mtimeMs < 60 * 60 * 1000) {
                continue;
              }
            } catch (error) {
              if (isFileSystemError(error) && error.code === "ENOENT") {
                continue;
              }
              throw error;
            }
          }
          files.push(path.relative(root, entryPath).split(path.sep).join("/"));
        }
      }
    }

    await visit(root);
    return files;
  },

  async save(storageKey: string, data: Buffer) {
    if (process.env.STORAGE_DRIVER === "s3") {
      const { bucket, client, prefix } = getS3Configuration();
      const key = getS3Key(storageKey, prefix);
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: data,
            ContentLength: data.length,
            IfNoneMatch: "*"
          }),
          { abortSignal: AbortSignal.timeout(s3RequestTimeoutMs) }
        );
      } catch (error) {
        if (!isS3PreconditionFailure(error)) {
          throw error;
        }
        const existing = await readS3Object(storageKey);
        if (existing.equals(data)) {
          return;
        }
        throw new AppError("Attachment content already exists.", 409);
      }
      return;
    }

    if (process.env.STORAGE_DRIVER && process.env.STORAGE_DRIVER !== "local") {
      throw new AppError("STORAGE_DRIVER must be either local or s3.", 500);
    }

    const filePath = getStoragePath(storageKey);
    const directory = path.dirname(filePath);
    await mkdir(directory, { recursive: true });
    const stagingPath = path.join(directory, `${uploadPrefix}${randomUUID()}`);
    try {
      await writeFile(stagingPath, data, { flag: "wx", mode: 0o600 });
      // Publish a complete file atomically without replacing a concurrent upload.
      await link(stagingPath, filePath);
    } catch (error) {
      if (isFileSystemError(error) && error.code === "EEXIST") {
        const existing = await readFile(filePath);
        if (existing.equals(data)) {
          return;
        }
        throw new AppError("Attachment content already exists.", 409);
      }
      throw error;
    } finally {
      try {
        await unlink(stagingPath);
      } catch (error) {
        if (!isFileSystemError(error) || error.code !== "ENOENT") {
          throw error;
        }
      }
    }
  },

  async read(storageKey: string) {
    if (process.env.STORAGE_DRIVER === "s3") {
      getStoragePath(storageKey);
      return readS3Object(storageKey);
    }

    if (process.env.STORAGE_DRIVER && process.env.STORAGE_DRIVER !== "local") {
      throw new AppError("STORAGE_DRIVER must be either local or s3.", 500);
    }

    try {
      return await readFile(getStoragePath(storageKey));
    } catch (error) {
      if (isFileSystemError(error) && error.code === "ENOENT") {
        throw new AppError("Attachment content not found.", 404);
      }
      throw error;
    }
  },

  async remove(storageKey: string) {
    if (process.env.STORAGE_DRIVER === "s3") {
      const { bucket, client, prefix } = getS3Configuration();
      await client.send(
      new DeleteObjectCommand({ Bucket: bucket, Key: getS3Key(storageKey, prefix) }),
      { abortSignal: AbortSignal.timeout(s3RequestTimeoutMs) }
      );
      return;
    }

    if (process.env.STORAGE_DRIVER && process.env.STORAGE_DRIVER !== "local") {
      throw new AppError("STORAGE_DRIVER must be either local or s3.", 500);
    }

    try {
      await unlink(getStoragePath(storageKey));
    } catch (error) {
      if (isFileSystemError(error) && error.code === "ENOENT") {
        return;
      }
      throw error;
    }
  }
};
