import "server-only";
import { readdir, rm, stat, statfs } from "node:fs/promises";
import path from "node:path";

// Archives share the data disk with PostgreSQL and uploads.
export const ARCHIVE_RESERVE_BYTES = 5 * 1024 ** 3;

export class ArchiveSpaceError extends Error {
  constructor() {
    super("Za mało wolnego miejsca na przygotowanie ZIP-a. Spróbuj później lub pobieraj zdjęcia pojedynczo.");
    this.name = "ArchiveSpaceError";
  }
}

/** Call only while no archive build is active, including concurrent requests. */
export async function ensureArchiveSpace(
  directory: string,
  totalBytes: number,
  fileCount: number,
): Promise<void> {
  if (!Number.isSafeInteger(totalBytes) || totalBytes < 0 || !Number.isSafeInteger(fileCount) || fileCount < 0) {
    throw new ArchiveSpaceError();
  }

  const entries = await readdir(directory, { withFileTypes: true });
  // A killed process cannot execute its catch/finally cleanup.
  for (const entry of entries) {
    if (entry.isFile() && /^\.[a-f0-9]{24}-\d+\.tmp$/.test(entry.name)) {
      await rm(path.join(directory, entry.name), { force: true });
    }
  }

  const disk = await statfs(directory);
  let available = disk.bavail * disk.bsize;
  const required = totalBytes + Math.max(1024 ** 2, fileCount * 1024) + ARCHIVE_RESERVE_BYTES;
  if (available >= required) return;

  const archives = await Promise.all(entries
    .filter((entry) => entry.isFile() && /^[a-f0-9]{24}\.zip$/.test(entry.name))
    .map(async (entry) => {
      const filePath = path.join(directory, entry.name);
      const info = await stat(filePath);
      return { filePath, size: info.size, modified: info.mtimeMs };
    }));
  archives.sort((a, b) => a.modified - b.modified);

  // Keep existing downloads when even removing all cache would be insufficient.
  if (available + archives.reduce((sum, archive) => sum + archive.size, 0) < required) {
    throw new ArchiveSpaceError();
  }
  for (const archive of archives) {
    await rm(archive.filePath, { force: true });
    // Unlinked files can still occupy space while another guest downloads them.
    const current = await statfs(directory);
    available = current.bavail * current.bsize;
    if (available >= required) return;
  }
  throw new ArchiveSpaceError();
}
