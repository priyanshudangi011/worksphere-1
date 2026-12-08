import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { AppError } from "../../errors/app-error.js";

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

function isFileSystemError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

export const attachmentStorageService = {
  async listStorageKeys() {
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
          files.push(path.relative(root, entryPath).split(path.sep).join("/"));
        }
      }
    }

    await visit(root);
    return files;
  },

  async save(storageKey: string, data: Buffer) {
    const filePath = getStoragePath(storageKey);
    await mkdir(path.dirname(filePath), { recursive: true });
    try {
      await writeFile(filePath, data, { flag: "wx" });
    } catch (error) {
      if (isFileSystemError(error) && error.code === "EEXIST") {
        const existing = await readFile(filePath);
        if (existing.equals(data)) {
          return;
        }
        throw new AppError("Attachment content already exists.", 409);
      }
      throw error;
    }
  },

  async read(storageKey: string) {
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
