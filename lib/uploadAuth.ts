import "server-only";
import crypto from "node:crypto";

function jwtSecret(): string {
  return process.env.JWT_SECRET ?? "";
}

export function createUploadJwt(path: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
    "base64url",
  );
  const payload = Buffer.from(
    JSON.stringify({
      aud: "authenticated",
      role: "authenticated",
      iss: "wedding-upload",
      sub: crypto.randomUUID(),
      upload_path: path,
      iat: now,
      exp: now + 3 * 60 * 60,
    }),
  ).toString("base64url");
  const signature = crypto
    .createHmac("sha256", jwtSecret())
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `${header}.${payload}.${signature}`;
}
