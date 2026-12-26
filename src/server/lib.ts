import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";

export type User = {
  id: string; email: string; name: string; gender: "woman" | "man" | null; dob: string | null;
  id_status: "none" | "pending" | "approved" | "rejected"; id_note: string;
  id_card_key: string | null; id_selfie_key: string | null; banned_at: number | null; created_at: number;
};
export type Vars = { user: User | null; admin: boolean };
export type App = { Bindings: Env; Variables: Vars };
export type Ctx = Context<App>;

export const HOUR = 3600_000;
export const id = () => crypto.randomUUID().replaceAll("-", "");

export function fail(status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 502 | 503, message: string): never {
  throw new HTTPException(status, { message });
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256 = async (text: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
export async function hmac512(key: string, text: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text)));
}
/** Compares two strings without leaking where they differ. */
export async function same(a: string, b: string) {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

/** Counts a hit and refuses once there are more than `max` in the window. */
export async function limit(env: Env, bucket: string, max: number, seconds: number) {
  const now = Date.now();
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (bucket, hits, resets_at) VALUES (?1, 1, ?2)
     ON CONFLICT (bucket) DO UPDATE SET
       hits = CASE WHEN resets_at < ?3 THEN 1 ELSE hits + 1 END,
       resets_at = CASE WHEN resets_at < ?3 THEN ?2 ELSE resets_at END
     RETURNING hits`,
  ).bind(bucket, now + seconds * 1000, now).first<{ hits: number }>();
  if ((row?.hits ?? 0) > max) fail(429, "That's a lot of tries. Please wait a little and try again.");
}

export const me = (c: Ctx): User => c.get("user") ?? fail(401, "Please log in first.");
export function verified(c: Ctx): User {
  const u = me(c);
  if (u.id_status !== "approved") fail(403, "We need to check your ID before you can do that.");
  return u;
}
export function admin(c: Ctx): User {
  const u = me(c);
  if (!c.get("admin")) fail(403, "Only admins can do that.");
  return u;
}

export async function body(c: Ctx): Promise<Record<string, unknown>> {
  const data = await c.req.json().catch(() => null);
  if (!data || typeof data !== "object" || Array.isArray(data)) fail(400, "Something was missing from that request.");
  return data as Record<string, unknown>;
}
export function text(v: unknown, label: string, max: number, min = 1) {
  const s = typeof v === "string" ? v.trim() : "";
  if (s.length < min) fail(400, `Please add ${label}.`);
  if (s.length > max) fail(400, `Please keep ${label} under ${max} characters.`);
  return s;
}
export function pick<T extends string>(v: unknown, options: readonly T[], label: string): T {
  return options.includes(v as T) ? (v as T) : fail(400, `Please choose ${label}.`);
}
export function whole(v: unknown, min: number, max: number, label: string) {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) fail(400, `${label} must be between ${min} and ${max}.`);
  return v;
}

export async function mail(env: Env, to: string, subject: string, message: string) {
  if (!env.MAIL_FROM) return console.log(JSON.stringify({ event: "mail_skipped", subject }));
  try {
    await env.EMAIL.send({ from: env.MAIL_FROM, to, subject, text: `${message}\n\nTagalong\n${env.APP_URL}` });
  } catch (e) {
    console.error(JSON.stringify({ event: "mail_failed", subject, error: String(e) }));
  }
}

/** Checks what a file really is from its first bytes, not from its name. */
export function sniff(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | "audio/webm" | "audio/mp4" | "audio/ogg" | null {
  const at = (i: number, s: string) => [...s].every((ch, n) => b[i + n] === ch.charCodeAt(0));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && at(1, "PNG")) return "image/png";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "audio/webm";
  if (at(4, "ftyp")) return "audio/mp4";
  if (at(0, "OggS")) return "audio/ogg";
  return null;
}
/** Reads an upload of at most `mb` megabytes and checks its type. */
export async function upload(c: Ctx, type: "image" | "audio", mb: number) {
  const max = mb * 1024 * 1024;
  if (Number(c.req.header("content-length") ?? 0) > max) fail(413, `That file is too big. The limit is ${mb} MB.`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (c.req.raw.body ?? fail(400, "No file arrived.")) as ReadableStream<Uint8Array>) {
    size += chunk.length;
    if (size > max) fail(413, `That file is too big. The limit is ${mb} MB.`);
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length; }
  const mime = sniff(bytes);
  if (!mime?.startsWith(type)) fail(400, type === "image" ? "Please use a JPG, PNG or WebP photo." : "That recording didn't work. Please try again.");
  return { bytes, mime };
}
export function fileResponse(file: R2ObjectBody, cache: string) {
  return new Response(file.body, {
    headers: { "content-type": file.httpMetadata?.contentType ?? "application/octet-stream", "content-length": String(file.size), "cache-control": cache, "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" },
  });
}
