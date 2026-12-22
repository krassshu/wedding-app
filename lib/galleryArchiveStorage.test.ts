import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

vi.mock("server-only", () => ({}));
const disk = vi.hoisted(() => ({ free: 0, afterDelete: 0 }));
vi.mock("node:fs/promises", async (original) => ({
  ...await original<typeof import("node:fs/promises")>(),
  statfs: vi.fn(async () => {
    const free = disk.free;
    if (disk.afterDelete) disk.free = disk.afterDelete;
    return { bavail: free, bsize: 1 };
  }),
}));
import { ARCHIVE_RESERVE_BYTES, ArchiveSpaceError, ensureArchiveSpace } from "./galleryArchiveStorage";
let directory: string;
const oldZip = "a".repeat(24) + ".zip";
const newerZip = "b".repeat(24) + ".zip";
const required = ARCHIVE_RESERVE_BYTES + 1024 ** 2 + 100;

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "wedding-archive-space-"));
  disk.free = required; disk.afterDelete = 0;
});
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

describe("archive disk budget", () => {
  it("keeps existing ZIPs when there is room for the archive and database reserve", async () => {
    await writeFile(path.join(directory, oldZip), "archive");
    await ensureArchiveSpace(directory, 100, 1);
    expect(await readdir(directory)).toEqual([oldZip]);
  });
  it("rejects insufficient space before consuming the database reserve", async () => {
    disk.free = required - 1;
    await expect(ensureArchiveSpace(directory, 100, 1)).rejects.toBeInstanceOf(ArchiveSpaceError);
  });
  it("cleans interrupted archive files but leaves unrelated files untouched", async () => {
    await writeFile(path.join(directory, "." + "a".repeat(24) + "-42.tmp"), "partial");
    await writeFile(path.join(directory, "unrelated.tmp"), "keep");
    await ensureArchiveSpace(directory, 100, 1);
    expect(await readdir(directory)).toEqual(["unrelated.tmp"]);
  });
  it("reclaims the oldest ZIP first and stops as soon as sufficient space is available", async () => {
    await writeFile(path.join(directory, oldZip), Buffer.alloc(100));
    await writeFile(path.join(directory, newerZip), Buffer.alloc(100));
    await utimes(path.join(directory, oldZip), 1, 1);
    disk.free = required - 50; disk.afterDelete = required;
    await ensureArchiveSpace(directory, 100, 1);
    expect(await readdir(directory)).toEqual([newerZip]);
  });
  it("does not delete usable archives when reclaiming all cache would still be insufficient", async () => {
    await writeFile(path.join(directory, oldZip), Buffer.alloc(10));
    disk.free = required - 100;
    await expect(ensureArchiveSpace(directory, 100, 1)).rejects.toBeInstanceOf(ArchiveSpaceError);
    expect(await readdir(directory)).toEqual([oldZip]);
  });
  it("rechecks actual free space after unlinking a ZIP still held by a download", async () => {
    await writeFile(path.join(directory, oldZip), Buffer.alloc(100));
    disk.free = required - 50;
    await expect(ensureArchiveSpace(directory, 100, 1)).rejects.toBeInstanceOf(ArchiveSpaceError);
  });
});
