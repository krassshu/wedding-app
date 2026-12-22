import { afterEach, expect, it, vi } from "vitest";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/adminSupabase", () => ({ internalObjectUrl: (name: string) => `https://storage.test/${name}` }));
let directory: string;
afterEach(async () => {
  vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules();
  if (directory) await rm(directory, { recursive: true, force: true });
});
it("serializes concurrent preparation and creates one downloadable ZIP", async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "wedding-zip-build-"));
  vi.stubEnv("GALLERY_ARCHIVE_DIR", directory);
  const fetchFile = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])));
  vi.stubGlobal("fetch", fetchFile);
  const api = await import("./galleryArchiveCache");
  const files = [{ path: "gallery/example.png", size: 3, createdAt: "2026-12-22T12:00:00Z" }];
  const states = await Promise.all(Array.from({ length: 5 }, () => api.prepareGalleryArchive(files)));
  expect(new Set(states.map((state) => state.id)).size).toBe(1);
  await vi.waitFor(async () => expect((await api.galleryArchiveStatus(states[0].id))?.status).toBe("ready"));
  expect(fetchFile).toHaveBeenCalledTimes(1);
  expect(await readdir(directory)).toEqual([`${states[0].id}.zip`]);
  const response = await api.galleryArchiveResponse(states[0].id, new Request("https://app.test/zip"));
  expect(response?.status).toBe(200);
  const bytes = new Uint8Array(await response!.arrayBuffer());
  expect([...bytes.slice(0, 4)]).toEqual([80, 75, 3, 4]);
  expect(Number(response!.headers.get("content-length"))).toBe(bytes.length);
});
