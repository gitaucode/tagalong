import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { ageFrom } from "../shared";
import { type App, type Ctx, type User, body, fail, id, limit, mail, me, pick, same, sha256, text, upload } from "./lib";

const DAYS_30 = 30 * 24 * 3600;
const COOKIE = "session";

export async function whoIs(c: Ctx): Promise<User | null> {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  return c.env.DB.prepare("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.banned_at IS NULL")
    .bind(await sha256(token), Date.now()).first<User>();
}
export const isAdmin = (env: Env, u: User | null) =>
  !!u && env.ADMIN_EMAILS.toLowerCase().split(",").map((s) => s.trim()).filter(Boolean).includes(u.email);

const local = (c: Ctx) => c.env.APP_ENV === "local" && ["localhost", "127.0.0.1"].includes(new URL(c.req.url).hostname);

export const account = new Hono<App>();

account.post("/login/code", async (c) => {
  const email = text((await body(c)).email, "your email", 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, "That email doesn't look right.");
  await limit(c.env, `code:${email}`, 5, 3600);
  await limit(c.env, `codeip:${c.req.header("cf-connecting-ip") ?? "local"}`, 20, 3600);
  if (!local(c) && !c.env.MAIL_FROM) fail(503, "Login emails aren't set up yet.");
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, "0");
  await c.env.DB.prepare(
    "INSERT INTO login_codes (email, code_hash, expires_at) VALUES (?1, ?2, ?3) ON CONFLICT (email) DO UPDATE SET code_hash = ?2, expires_at = ?3, attempts = 0",
  ).bind(email, await sha256(`${email}:${code}`), Date.now() + 10 * 60_000).run();
  if (local(c)) return c.json({ ok: true, code }); // only ever on your own computer
  c.executionCtx.waitUntil(mail(c.env, email, `${code} is your Tagalong code`, `Your login code is ${code}. It works for 10 minutes.\n\nIf you didn't ask for it, you can ignore this email.`));
  return c.json({ ok: true });
});

account.post("/login", async (c) => {
  const b = await body(c);
  const email = text(b.email, "your email", 200).toLowerCase();
  const code = text(b.code, "the code", 6, 6);
  // Count the attempt first, so parallel guesses can't get around the limit.
  const row = await c.env.DB.prepare("UPDATE login_codes SET attempts = attempts + 1 WHERE email = ? AND expires_at > ? RETURNING code_hash, attempts")
    .bind(email, Date.now()).first<{ code_hash: string; attempts: number }>();
  if (!row || row.attempts > 5 || !(await same(row.code_hash, await sha256(`${email}:${code}`)))) fail(400, "That code isn't right or has expired.");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM login_codes WHERE email = ?").bind(email),
    c.env.DB.prepare("INSERT INTO users (id, email, created_at) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING").bind(id(), email, Date.now()),
  ]);
  const user = (await c.env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first<User>())!;
  if (user.banned_at) fail(403, "This account has been closed.");
  const token = id() + id();
  await c.env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(await sha256(token), user.id, Date.now() + DAYS_30 * 1000).run();
  setCookie(c, COOKIE, token, { httpOnly: true, secure: !local(c), sameSite: "Lax", path: "/", maxAge: DAYS_30 });
  return c.json({ ok: true });
});

account.post("/logout", async (c) => {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
});

account.get("/me", async (c) => {
  const u = c.get("user");
  const test = c.env.APP_ENV !== "live";
  if (!u) return c.json({ user: null, test });
  const [profile, unread] = await Promise.all([
    c.env.DB.prepare("SELECT status FROM profiles WHERE user_id = ?").bind(u.id).first<{ status: string }>(),
    c.env.DB.prepare(
      `SELECT COUNT(DISTINCT t.id) n FROM threads t JOIN messages m ON m.thread_id = t.id
       WHERE (t.customer_id = ?1 AND m.id > t.customer_seen OR t.companion_id = ?1 AND m.id > t.companion_seen) AND m.sender_id IS NOT ?1`,
    ).bind(u.id).first<{ n: number }>(),
  ]);
  return c.json({ user: { id: u.id, email: u.email, name: u.name, gender: u.gender, dob: u.dob, idStatus: u.id_status, idNote: u.id_note, admin: c.get("admin"), profile: profile?.status ?? null, unread: unread?.n ?? 0 }, test });
});

// ID check: name, birthday and gender first, then two pictures.
account.post("/me/details", async (c) => {
  const u = me(c);
  if (u.id_status === "approved" || u.id_status === "pending") fail(409, "Your details are already with us. Contact support to change them.");
  const b = await body(c);
  const name = text(b.name, "your first name", 40);
  const gender = pick(b.gender, ["woman", "man"], "woman or man");
  const dob = text(b.dob, "your date of birth", 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob))) fail(400, "Please add your date of birth.");
  const age = ageFrom(dob);
  if (age < 18) fail(403, "You need to be 18 or over to use Tagalong.");
  if (age > 110) fail(400, "Please check your date of birth.");
  await c.env.DB.prepare("UPDATE users SET name = ?, gender = ?, dob = ? WHERE id = ?").bind(name, gender, dob, u.id).run();
  return c.json({ ok: true });
});

account.put("/me/id/:which", async (c) => {
  const u = me(c);
  const which = pick(c.req.param("which"), ["card", "selfie"], "a picture");
  if (u.id_status === "approved" || u.id_status === "pending") fail(409, "Your ID is already with us.");
  await limit(c.env, `id:${u.id}`, 20, 3600);
  const { bytes, mime } = await upload(c, "image", 8);
  const key = `id/${u.id}/${which}-${id()}`;
  await c.env.FILES.put(key, bytes, { httpMetadata: { contentType: mime } });
  const old = which === "card" ? u.id_card_key : u.id_selfie_key;
  await c.env.DB.prepare(`UPDATE users SET ${which === "card" ? "id_card_key" : "id_selfie_key"} = ? WHERE id = ?`).bind(key, u.id).run();
  if (old) await c.env.FILES.delete(old);
  return c.json({ ok: true });
});

account.post("/me/id/send", async (c) => {
  const u = me(c);
  if (!u.name || !u.dob || !u.gender) fail(400, "Please fill in your details first.");
  if (!u.id_card_key || !u.id_selfie_key) fail(400, "Please add both pictures.");
  await c.env.DB.prepare("UPDATE users SET id_status = 'pending', id_note = '' WHERE id = ? AND id_status IN ('none','rejected')").bind(u.id).run();
  return c.json({ ok: true });
});

// Removes everything personal. Past bookings stay, without a name, for the money records.
account.delete("/me", async (c) => {
  const u = me(c);
  const open = await c.env.DB.prepare(
    `SELECT COUNT(*) n FROM bookings WHERE (customer_id = ?1 OR companion_id = ?1)
       AND (status IN ('unpaid','requested','accepted') OR refund_status IN ('needed','sent','failed') OR payout_status IN ('waiting','on_hold','ready','sending','failed'))`,
  ).bind(u.id).first<{ n: number }>();
  if (open?.n) fail(409, "You still have an open booking or payment. You can delete your account once it's finished.");
  const files = await c.env.DB.prepare("SELECT key FROM photos WHERE user_id = ?1 UNION SELECT key || '/small' FROM photos WHERE user_id = ?1 UNION SELECT voice_key FROM profiles WHERE user_id = ?1 AND voice_key IS NOT NULL").bind(u.id).all<{ key: string }>();
  const keys = [...files.results.map((f) => f.key), u.id_card_key, u.id_selfie_key].filter((k): k is string => !!k);
  if (keys.length) await c.env.FILES.delete(keys);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM photos WHERE user_id = ?").bind(u.id),
    c.env.DB.prepare("DELETE FROM profiles WHERE user_id = ?").bind(u.id),
    c.env.DB.prepare("DELETE FROM saved WHERE user_id = ?1 OR companion_id = ?1").bind(u.id),
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(u.id),
    c.env.DB.prepare("UPDATE messages SET body = '(deleted)' WHERE sender_id = ?").bind(u.id),
    c.env.DB.prepare("UPDATE users SET email = 'deleted-' || id, name = 'Deleted account', dob = NULL, gender = NULL, id_status = 'none', id_card_key = NULL, id_selfie_key = NULL WHERE id = ?").bind(u.id),
  ]);
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
});
