import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/adminSupabase", () => ({
  adminConfigured: () => true,
  adminListArchiveFiles: async () => [{ path: "gallery/example123.png", size: 10 }],
  adminDeletePhotos: vi.fn(),
  adminListPhotos: vi.fn(),
  isSafePath: () => true,
}));
vi.mock("@/lib/galleryArchiveCache", () => ({
  galleryArchiveResponse: async () => new Response("zip"),
  galleryArchiveStatus: async () => ({ status: "ready" }),
  prepareGalleryArchive: async () => ({ status: "building" }),
}));
vi.mock("@/lib/photoArchive", () => ({ streamPhotoZip: vi.fn() }));

import { POST as authorize } from "@/app/api/upload/authorize/route";
import { GET as access, POST as legacyAccess } from "@/app/api/upload/access/route";
import { GET as archive, POST as prepareArchive } from "@/app/api/gallery/archive/route";
import { POST as deletePhotos } from "@/app/api/admin/delete/route";
import { GET as adminPhotos } from "@/app/api/admin/photos/route";
import { GET as download, POST as downloadSelected } from "@/app/api/admin/download/route";
import { GET as health } from "@/app/api/admin/storage-health/route";
import { MAX_UPLOAD_BYTES } from "@/lib/uploadPolicy";

function upload(body: object) {
  return new Request("https://example.test/api/upload/authorize", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
const valid = { path: "gallery/testfile123.png", size: 1024, type: "image/png" };

beforeEach(() => {
  vi.stubEnv("UPLOAD_GUEST_CODE", "");
  vi.stubEnv("UPLOAD_SESSION_SECRET", "");
  vi.stubEnv("JWT_SECRET", "test-only-signing-secret-at-least-32-characters");
  vi.stubEnv("SUPABASE_INTERNAL_URL", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("public guest access", () => {
  it("issues a path-scoped upload ticket without cookies or a guest code", async () => {
    const response = await authorize(upload(valid));
    expect(response.status).toBe(200);
    const { token } = await response.json();
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    expect(payload.upload_path).toBe(valid.path);
    expect(payload.role).toBe("authenticated");
  });
  it.each([
    { ...valid, size: MAX_UPLOAD_BYTES + 1 },
    { ...valid, path: "gallery/testfile123.html", type: "text/html" },
    { ...valid, path: "../private.png" },
  ])("still rejects invalid file descriptors: %j", async (body) => {
    expect((await authorize(upload(body))).status).toBe(400);
  });
  it("fails closed when the upload signing configuration is missing", async () => {
    vi.stubEnv("JWT_SECRET", "");
    expect((await authorize(upload(valid))).status).toBe(503);
  });
  it("allows old clients to check access without setting a session cookie", async () => {
    for (const handler of [access, legacyAccess]) {
      const response = await handler();
      expect(await response.json()).toEqual({ authorized: true });
      expect(response.headers.has("set-cookie")).toBe(false);
    }
  });
  it("allows archive preparation, status and download without guest cookies", async () => {
    expect((await prepareArchive(new Request("https://example.test/api/gallery/archive", { method: "POST" }))).status).toBe(200);
    expect((await archive(new Request("https://example.test/api/gallery/archive?id=test"))).status).toBe(200);
    expect((await archive(new Request("https://example.test/api/gallery/archive?id=test&download=1"))).status).toBe(200);
  });
  it("still rate-limits upload requests", async () => {
    const request = () => new Request("https://example.test/api/upload/authorize", {
      method: "POST", headers: { "x-forwarded-for": "192.0.2.123" }, body: "{}",
    });
    for (let i = 0; i < 600; i++) await authorize(request());
    const response = await authorize(request());
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
  });
});

describe("administrator access remains private", () => {
  it("rejects all protected operations without an administrator cookie", async () => {
    const request = () => new Request("https://example.test/api/admin/test", {
      method: "POST", body: JSON.stringify({ paths: [valid.path] }),
    });
    const results = await Promise.all([
      deletePhotos(request()), adminPhotos(), download(request()),
      downloadSelected(request()), health(),
    ]);
    expect(results.map((response) => response.status)).toEqual([401, 401, 401, 401, 401]);
  });
});
