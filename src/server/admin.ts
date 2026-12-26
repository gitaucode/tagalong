import { Hono } from "hono";
import { ageFrom } from "../shared";
import { type App, type Ctx, type User, admin as mustBeAdmin, body, fail, fileResponse, mail, pick, text } from "./lib";
import { getBooking, note, payOut, refund } from "./money";

export const admin = new Hono<App>();
admin.use("*", async (c, next) => { mustBeAdmin(c); await next(); });

const log = (c: Ctx, action: string, target: string) =>
  c.env.DB.prepare("INSERT INTO admin_log (admin_id, action, target, created_at) VALUES (?,?,?,?)").bind(c.get("user")!.id, action, target, Date.now());

admin.get("/overview", async (c) => {
  const db = c.env.DB;
  const [ids, profiles, disputes, reports, payouts, refunds] = await db.batch([
    db.prepare("SELECT id, name, email, gender, dob, id_card_key IS NOT NULL card, id_selfie_key IS NOT NULL selfie FROM users WHERE id_status = 'pending' AND banned_at IS NULL ORDER BY created_at LIMIT 100"),
    db.prepare(`SELECT u.id, u.name, u.gender, u.dob, u.id_status, p.city, p.kind, p.headline, p.about, p.languages, p.price, p.mode, p.accepts, p.voice_key IS NOT NULL voice,
      (SELECT group_concat(id) FROM photos WHERE user_id = u.id) photos FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.status = 'pending' AND u.banned_at IS NULL ORDER BY p.created_at LIMIT 100`),
    db.prepare(`SELECT d.id, d.booking_id booking, d.reason, d.details, d.created_at at, b.title, b.total, b.fee, b.starts_at startsAt, x.name customer, y.name companion FROM disputes d
      JOIN bookings b ON b.id = d.booking_id JOIN users x ON x.id = b.customer_id JOIN users y ON y.id = b.companion_id WHERE d.resolved_at IS NULL ORDER BY d.created_at LIMIT 100`),
    db.prepare(`SELECT r.id, r.reason, r.details, r.created_at at, x.name reporter, y.name reported, y.id reportedId, (SELECT COUNT(*) FROM reports WHERE reported_id = y.id) total FROM reports r
      JOIN users x ON x.id = r.reporter_id JOIN users y ON y.id = r.reported_id WHERE r.closed_at IS NULL ORDER BY r.created_at LIMIT 100`),
    db.prepare("SELECT b.id, b.title, b.total, b.fee, b.payout_status status, b.payout_due_at due, u.name FROM bookings b JOIN users u ON u.id = b.companion_id WHERE b.payout_status IN ('ready','sending','failed') ORDER BY b.payout_due_at LIMIT 200"),
    db.prepare("SELECT b.id, b.title, b.total, b.refund_status status, u.name FROM bookings b JOIN users u ON u.id = b.customer_id WHERE b.refund_status IN ('needed','sent','failed') ORDER BY b.created_at LIMIT 200"),
  ]);
  const aged = (rows: unknown[]) => (rows as { dob: string }[]).map(({ dob, ...r }) => ({ ...r, dob, age: dob ? ageFrom(dob) : null }));
  return c.json({ ids: aged(ids!.results), profiles: aged(profiles!.results), disputes: disputes!.results, reports: reports!.results, payouts: payouts!.results, refunds: refunds!.results });
});

admin.get("/id/:user/:which", async (c) => {
  const which = pick(c.req.param("which"), ["card", "selfie"], "a picture");
  const u = await c.env.DB.prepare("SELECT id_card_key, id_selfie_key FROM users WHERE id = ?").bind(c.req.param("user")).first<User>();
  const key = which === "card" ? u?.id_card_key : u?.id_selfie_key;
  const file = key ? await c.env.FILES.get(key) : null;
  if (!file) fail(404, "Not found.");
  await log(c, `viewed ID ${which}`, c.req.param("user")).run();
  return fileResponse(file, "private, no-store");
});

admin.post("/id/:user", async (c) => {
  const b = await body(c);
  const ok = b.approve === true;
  const why = ok ? "" : text(b.note, "a reason", 300);
  const u = await c.env.DB.prepare("SELECT * FROM users WHERE id = ? AND id_status = 'pending'").bind(c.req.param("user")).first<User>();
  if (!u) fail(409, "That ID has already been checked.");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET id_status = ?, id_note = ?, id_card_key = NULL, id_selfie_key = NULL WHERE id = ?").bind(ok ? "approved" : "rejected", why, u.id),
    log(c, ok ? "approved ID" : "rejected ID", u.id),
  ]);
  // The pictures are deleted as soon as there's a decision. Only the result is kept.
  const keys = [u.id_card_key, u.id_selfie_key].filter((k): k is string => !!k);
  if (keys.length) await c.env.FILES.delete(keys);
  c.executionCtx.waitUntil(mail(c.env, u.email, ok ? "Your ID check is done" : "We couldn't confirm your ID", ok ? "You're all set. You can now message and book people." : `${why}\nYou can send new pictures here: ${c.env.APP_URL}/account`));
  return c.json({ ok: true });
});

admin.post("/profile/:user", async (c) => {
  const b = await body(c);
  const ok = b.approve === true;
  const why = ok ? "" : text(b.note, "a reason", 300);
  const u = await c.env.DB.prepare("SELECT email, id_status FROM users WHERE id = ?").bind(c.req.param("user")).first<{ email: string; id_status: string }>();
  if (!u) fail(404, "Not found.");
  if (ok && u.id_status !== "approved") fail(409, "Check this person's ID first.");
  const r = await c.env.DB.prepare("UPDATE profiles SET status = ?1, status_note = ?2, live_at = CASE WHEN ?1 = 'live' THEN COALESCE(live_at, ?3) ELSE live_at END WHERE user_id = ?4 AND status = 'pending'")
    .bind(ok ? "live" : "rejected", why, Date.now(), c.req.param("user")).run();
  if (!r.meta.changes) fail(409, "That profile has already been checked.");
  await log(c, ok ? "approved profile" : "rejected profile", c.req.param("user")).run();
  c.executionCtx.waitUntil(mail(c.env, u.email, ok ? "Your profile is live" : "Your profile needs a change", ok ? "People can now find and book you." : `${why}\nEdit it here: ${c.env.APP_URL}/offer`));
  return c.json({ ok: true });
});

admin.post("/dispute/:id", async (c) => {
  const b = await body(c);
  const outcome = pick(b.outcome, ["refund", "payout"], "an outcome"), why = text(b.note, "a short explanation", 500);
  const d = await c.env.DB.prepare("UPDATE disputes SET outcome = ?, outcome_note = ?, resolved_at = ? WHERE id = ? AND resolved_at IS NULL RETURNING booking_id").bind(outcome, why, Date.now(), c.req.param("id")).first<{ booking_id: string }>();
  if (!d) fail(409, "That problem has already been decided.");
  await c.env.DB.batch([
    outcome === "refund"
      ? c.env.DB.prepare("UPDATE bookings SET payout_status = 'cancelled', refund_status = 'needed' WHERE id = ? AND payout_status = 'on_hold'").bind(d.booking_id)
      : c.env.DB.prepare("UPDATE bookings SET payout_status = 'waiting', payout_due_at = COALESCE(payout_due_at, ends_at) WHERE id = ? AND payout_status = 'on_hold'").bind(d.booking_id),
    log(c, `dispute: ${outcome}`, d.booking_id),
  ]);
  if (outcome === "refund") await refund(c.env, d.booking_id);
  const booking = (await getBooking(c.env, d.booking_id))!;
  await note(c.env, booking.customer_id, booking.companion_id, outcome === "refund" ? "Our team has decided on a full refund." : "Our team has decided the payout should go ahead.");
  return c.json({ ok: true });
});

admin.post("/report/:id/close", async (c) => {
  await c.env.DB.batch([c.env.DB.prepare("UPDATE reports SET closed_at = ? WHERE id = ? AND closed_at IS NULL").bind(Date.now(), c.req.param("id")), log(c, "closed report", c.req.param("id"))]);
  return c.json({ ok: true });
});

admin.post("/ban/:user", async (c) => {
  const target = c.req.param("user");
  if (target === c.get("user")!.id) fail(400, "You can't close your own account here.");
  const now = Date.now();
  // Paid bookings that haven't happened are refunded to whoever paid.
  const [, , , hit] = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET banned_at = ? WHERE id = ?").bind(now, target),
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(target),
    c.env.DB.prepare("UPDATE bookings SET status = 'cancelled' WHERE (customer_id = ?1 OR companion_id = ?1) AND status = 'unpaid'").bind(target),
    c.env.DB.prepare("UPDATE bookings SET status = 'cancelled', refund_status = 'needed' WHERE (customer_id = ?1 OR companion_id = ?1) AND status IN ('requested','accepted') AND starts_at > ?2 RETURNING id").bind(target, now),
    c.env.DB.prepare("UPDATE reports SET closed_at = ? WHERE reported_id = ? AND closed_at IS NULL").bind(now, target),
    log(c, "closed account", target),
  ]);
  for (const b of hit!.results as { id: string }[]) await refund(c.env, b.id);
  return c.json({ ok: true });
});

admin.post("/payout/:id", async (c) => {
  await log(c, "sent payout", c.req.param("id")).run();
  await payOut(c.env, c.req.param("id"));
  const b = await getBooking(c.env, c.req.param("id"));
  if (b?.payout_status === "failed") fail(502, "Paystack didn't accept that payout. Check the number and your Paystack balance.");
  return c.json({ ok: true });
});
admin.post("/refund/:id", async (c) => {
  await log(c, "retried refund", c.req.param("id")).run();
  await refund(c.env, c.req.param("id"));
  return c.json({ ok: true });
});
