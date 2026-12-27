import { Hono } from "hono";
import { BOOK_DAYS_AHEAD, HOURS_MAX, KINDS, OFFERS, PRICE_MAX, PRICE_MIN, START_TIMES, type Kind, ageFrom, eatDay, eatTime, eatWeekday } from "../shared";
import { type App, type Ctx, HOUR, body, fail, fileResponse, id, limit, me, pick, text, upload, verified, whole } from "./lib";
import { UNPAID_MINUTES } from "./money";

/** Who the public can see. Sample people only show on a test site. */
export const visible = (env: Env) => `p.status = 'live' AND u.id_status = 'approved' AND u.banned_at IS NULL${env.APP_ENV === "live" ? " AND u.sample = 0" : ""}`;
const NOT_BLOCKED = "NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = u.id AND b.blocked_id = ?1) OR (b.blocker_id = ?1 AND b.blocked_id = u.id))";

type Row = {
  id: string; name: string; dob: string; gender: "woman" | "man"; city: string; kind: Kind; headline: string; about: string; languages: string;
  price: number; mode: string; accepts: string; days: string; voice_key: string | null; live_at: number; sample: number; photos: string | null; done: number; rating: number | null; reviews: number;
};
const SELECT = `SELECT u.id, u.name, u.dob, u.gender, p.city, p.kind, p.headline, p.about, p.languages, p.price, p.mode, p.accepts, p.days, p.voice_key, p.live_at, u.sample,
  (SELECT group_concat(id) FROM (SELECT id FROM photos WHERE user_id = u.id ORDER BY position)) photos,
  (SELECT COUNT(*) FROM bookings WHERE companion_id = u.id AND status = 'done') done,
  (SELECT ROUND(AVG(rating), 1) FROM reviews WHERE companion_id = u.id) rating,
  (SELECT COUNT(*) FROM reviews WHERE companion_id = u.id) reviews
  FROM profiles p JOIN users u ON u.id = p.user_id`;

// Only what the public may see: an age, never the birthday, email or phone number.
const card = (r: Row) => ({
  id: r.id, name: r.name, age: ageFrom(r.dob), gender: r.gender, city: r.city, kind: r.kind, headline: r.headline, languages: r.languages, price: r.price, mode: r.mode, accepts: r.accepts,
  days: r.days.split(",").filter(Boolean).map(Number), voice: !!r.voice_key, photos: (r.photos ?? "").split(",").filter(Boolean), done: r.done, rating: r.rating, reviews: r.reviews, sample: !!r.sample, isNew: Date.now() - r.live_at < 30 * 24 * HOUR,
});

type Busy = { starts_at: number; ends_at: number };
const BUSY = "ends_at > ?1 AND (status IN ('requested','accepted') OR (status = 'unpaid' AND created_at > ?2))";
function slots(days: string, busy: Busy[], hours: number, now: number) {
  return Array.from({ length: BOOK_DAYS_AHEAD + 1 }, (_, i) => {
    const day = eatDay(now + i * 24 * HOUR);
    const works = days.split(",").includes(String(eatWeekday(day)));
    const midnight = eatTime(day, "00:00") + 24 * HOUR;
    const times = !works ? [] : START_TIMES.filter((t) => {
      const start = eatTime(day, t), end = start + hours * HOUR;
      return start >= now + HOUR && end <= midnight && !busy.some((b) => start < b.ends_at && end > b.starts_at);
    });
    return { day, times };
  });
}

export const companions = new Hono<App>();

companions.get("/companions", async (c) => {
  const gender = pick(c.req.query("side"), ["woman", "man"], "a side");
  const viewer = c.get("user")?.id ?? "";
  const rows = await c.env.DB.prepare(`${SELECT} WHERE ${visible(c.env)} AND u.gender = ?2 AND ${NOT_BLOCKED} ORDER BY p.live_at DESC LIMIT 300`).bind(viewer, gender).all<Row>();
  // Enough for the quick preview to open without asking for anything else.
  const now = Date.now(), busy = new Map<string, Busy[]>();
  for (const b of (await c.env.DB.prepare(`SELECT companion_id id, starts_at, ends_at FROM bookings WHERE ${BUSY}`).bind(now, now - UNPAID_MINUTES * 60_000).all<Busy & { id: string }>()).results) busy.set(b.id, [...(busy.get(b.id) ?? []), b]);
  const people = rows.results.map((r) => {
    const free = slots(r.days, busy.get(r.id) ?? [], OFFERS[r.kind][0]![1], now).find((d) => d.times.length);
    return { ...card(r), about: r.about.slice(0, 300), next: free ? { day: free.day, time: free.times[0] } : null };
  });
  const saved = viewer ? (await c.env.DB.prepare("SELECT companion_id id FROM saved WHERE user_id = ?").bind(viewer).all<{ id: string }>()).results.map((s) => s.id) : [];
  return c.json({ people, saved });
});

companions.get("/companions/:id", async (c) => {
  const r = await c.env.DB.prepare(`${SELECT} WHERE ${visible(c.env)} AND u.id = ?2 AND ${NOT_BLOCKED}`).bind(c.get("user")?.id ?? "", c.req.param("id")).first<Row>();
  if (!r) fail(404, "This profile isn't available.");
  const reviews = await c.env.DB.prepare("SELECT r.rating, r.body, r.created_at at, u.name FROM reviews r JOIN users u ON u.id = r.customer_id WHERE r.companion_id = ? ORDER BY r.created_at DESC LIMIT 30").bind(r.id).all();
  return c.json({ person: { ...card(r), about: r.about }, reviews: reviews.results });
});

/** Start times that are still free, per day, for a booking of the given length. */
export async function freeTimes(env: Env, companion: string, hours: number, now = Date.now()) {
  const p = await env.DB.prepare("SELECT days FROM profiles WHERE user_id = ? AND status = 'live'").bind(companion).first<{ days: string }>();
  if (!p) return [];
  const busy = await env.DB.prepare(`SELECT starts_at, ends_at FROM bookings WHERE ${BUSY} AND companion_id = ?3`).bind(now, now - UNPAID_MINUTES * 60_000, companion).all<Busy>();
  return slots(p.days, busy.results, hours, now);
}
companions.get("/companions/:id/times", async (c) => c.json({ days: await freeTimes(c.env, c.req.param("id"), whole(Number(c.req.query("hours")), 1, HOURS_MAX, "Hours")) }));

companions.post("/saved/:id", async (c) => {
  await c.env.DB.prepare("INSERT INTO saved (user_id, companion_id) SELECT ?1, user_id FROM profiles WHERE user_id = ?2 ON CONFLICT DO NOTHING").bind(me(c).id, c.req.param("id")).run();
  return c.json({ ok: true });
});
companions.delete("/saved/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM saved WHERE user_id = ? AND companion_id = ?").bind(me(c).id, c.req.param("id")).run();
  return c.json({ ok: true });
});

// ---- Your own profile ----
const MAX_PHOTOS = 5;

companions.get("/profile", async (c) => {
  const u = me(c);
  const p = await c.env.DB.prepare("SELECT city, kind, headline, about, languages, price, mode, accepts, days, voice_key IS NOT NULL voice, payout_phone, status, status_note FROM profiles WHERE user_id = ?").bind(u.id).first();
  const photos = await c.env.DB.prepare("SELECT id FROM photos WHERE user_id = ? ORDER BY position").bind(u.id).all<{ id: string }>();
  return c.json({ profile: p, photos: photos.results.map((x) => x.id) });
});

companions.put("/profile", async (c) => {
  const u = me(c);
  const b = await body(c);
  const days = Array.isArray(b.days) ? [...new Set(b.days)].filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6) : [];
  if (!days.length) fail(400, "Please pick at least one day.");
  const phone = text(b.payoutPhone, "your M-Pesa number", 20).replace(/[\s-]/g, "").replace(/^\+?254/, "0");
  if (!/^0[17]\d{8}$/.test(phone)) fail(400, "Please enter an M-Pesa number like 0712 345 678.");
  const v = {
    city: text(b.city, "your city", 60), kind: pick(b.kind, Object.keys(KINDS), "an activity"), headline: text(b.headline, "a one-line offer", 60), about: text(b.about, "something about yourself (at least 40 characters)", 800, 40),
    languages: text(b.languages, "your languages", 80), price: whole(b.price, PRICE_MIN, PRICE_MAX, "Your price"), mode: pick(b.mode, ["person", "online", "both"], "how you'll meet"), accepts: pick(b.accepts, ["anyone", "woman", "man"], "who can book you"),
  };
  // New wording goes back for a check. Price, days and limits change straight away.
  await c.env.DB.prepare(
    `INSERT INTO profiles (user_id, city, kind, headline, about, languages, price, mode, accepts, days, payout_phone, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)
     ON CONFLICT (user_id) DO UPDATE SET
       status = CASE WHEN status IN ('live','paused') AND (headline <> ?4 OR about <> ?5 OR kind <> ?3) THEN 'pending' ELSE status END,
       recipient_code = CASE WHEN payout_phone <> ?11 THEN NULL ELSE recipient_code END,
       city = ?2, kind = ?3, headline = ?4, about = ?5, languages = ?6, price = ?7, mode = ?8, accepts = ?9, days = ?10, payout_phone = ?11`,
  ).bind(u.id, v.city, v.kind, v.headline, v.about, v.languages, v.price, v.mode, v.accepts, days.sort().join(","), phone, Date.now()).run();
  return c.json({ ok: true });
});

const recheck = (env: Env, userId: string) => env.DB.prepare("UPDATE profiles SET status = 'pending' WHERE user_id = ? AND status IN ('live','paused')").bind(userId);

/** Where the small copy of a photo is kept. */
export const small = (key: string) => `${key}/small`;
/** Null when it can't be done (say, the monthly free limit is used up). The original is used instead. */
async function resize(env: Env, bytes: Uint8Array<ArrayBuffer>, width: number) {
  try {
    const out = await env.IMAGES.input(new Blob([bytes]).stream()).transform({ width, fit: "scale-down" }).output({ format: "image/webp", quality: 74 });
    return await out.response().arrayBuffer();
  } catch (e) { console.warn(JSON.stringify({ at: "resize", width, error: String(e) })); return null; }
}

companions.post("/profile/photos", async (c) => {
  const u = me(c);
  await limit(c.env, `photo:${u.id}`, 30, 3600);
  const { bytes, mime } = await upload(c, "image", 8);
  const photo = id(), key = `photo/${u.id}/${photo}`;
  const [large, little] = await Promise.all([resize(c.env, bytes, 1080), resize(c.env, bytes, 420)]);
  await c.env.FILES.put(key, large ?? bytes, { httpMetadata: { contentType: large ? "image/webp" : mime } });
  if (little) await c.env.FILES.put(small(key), little, { httpMetadata: { contentType: "image/webp" } });
  const r = await c.env.DB.prepare(
    "INSERT INTO photos (id, user_id, key, position) SELECT ?1, ?2, ?3, COALESCE(MAX(position), 0) + 1 FROM photos WHERE user_id = ?2 HAVING COUNT(*) < ?4",
  ).bind(photo, u.id, key, MAX_PHOTOS).run();
  if (!r.meta.changes) {
    await c.env.FILES.delete([key, small(key)]);
    fail(409, `You can have up to ${MAX_PHOTOS} photos.`);
  }
  await recheck(c.env, u.id).run();
  return c.json({ id: photo });
});
companions.delete("/profile/photos/:photo", async (c) => {
  // A profile people can see always keeps at least one photo.
  const row = await c.env.DB.prepare(
    `DELETE FROM photos WHERE id = ?1 AND user_id = ?2 AND ((SELECT COUNT(*) FROM photos WHERE user_id = ?2) > 1
       OR NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = ?2 AND status IN ('live','paused','pending'))) RETURNING key`,
  ).bind(c.req.param("photo"), me(c).id).first<{ key: string }>();
  if (!row) fail(409, "Add another photo before you remove this one.");
  await c.env.FILES.delete([row.key, small(row.key)]);
  return c.json({ ok: true });
});
companions.put("/profile/voice", async (c) => {
  const u = me(c);
  await limit(c.env, `voice:${u.id}`, 20, 3600);
  const { bytes, mime } = await upload(c, "audio", 2);
  const old = await c.env.DB.prepare("SELECT voice_key FROM profiles WHERE user_id = ?").bind(u.id).first<{ voice_key: string | null }>();
  if (!old) fail(409, "Save your profile first.");
  const key = `voice/${u.id}/${id()}`;
  await c.env.FILES.put(key, bytes, { httpMetadata: { contentType: mime } });
  await c.env.DB.batch([c.env.DB.prepare("UPDATE profiles SET voice_key = ? WHERE user_id = ?").bind(key, u.id), recheck(c.env, u.id)]);
  if (old.voice_key) await c.env.FILES.delete(old.voice_key);
  return c.json({ ok: true });
});

companions.post("/profile/status", async (c) => {
  const u = me(c);
  const want = pick((await body(c)).status, ["pending", "paused", "live"], "a status");
  if (want === "pending") {
    if (u.id_status !== "approved" && u.id_status !== "pending") fail(400, "Please send your ID first.");
    const photos = await c.env.DB.prepare("SELECT COUNT(*) n FROM photos WHERE user_id = ?").bind(u.id).first<{ n: number }>();
    if (!photos?.n) fail(400, "Please add at least one photo.");
    await c.env.DB.prepare("UPDATE profiles SET status = 'pending', status_note = '' WHERE user_id = ? AND status IN ('draft','rejected')").bind(u.id).run();
  } else {
    verified(c);
    // Only a profile that was already approved can be switched on again.
    await c.env.DB.prepare("UPDATE profiles SET status = ?1 WHERE user_id = ?2 AND status = ?3").bind(want, u.id, want === "live" ? "paused" : "live").run();
  }
  return c.json({ ok: true });
});

export const media = new Hono<App>();
type Shown = { key: string | null; user_id: string; live: number };
async function show(c: Ctx, row: Shown | null) {
  if (!row?.key || !(row.live || row.user_id === c.get("user")?.id || c.get("admin"))) fail(404, "Not found.");
  if (row.key.startsWith("asset:")) return c.env.ASSETS.fetch(new URL(row.key.slice(6), c.req.url));
  const file = (c.req.query("size") === "small" ? await c.env.FILES.get(small(row.key)) : null) ?? (await c.env.FILES.get(row.key));
  if (!file) fail(404, "Not found.");
  return fileResponse(file, row.live ? "public, max-age=3600" : "private, no-store");
}
media.get("/photo/:id", async (c) =>
  show(c, await c.env.DB.prepare(`SELECT ph.key, ph.user_id, COALESCE(${visible(c.env)}, 0) live FROM photos ph JOIN users u ON u.id = ph.user_id LEFT JOIN profiles p ON p.user_id = ph.user_id WHERE ph.id = ?`).bind(c.req.param("id")).first<Shown>()));
media.get("/voice/:id", async (c) =>
  show(c, await c.env.DB.prepare(`SELECT p.voice_key key, p.user_id, ${visible(c.env)} live FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = ?`).bind(c.req.param("id")).first<Shown>()));
