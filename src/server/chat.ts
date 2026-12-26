import { Hono } from "hono";
import { REPORT_REASONS } from "../shared";
import { type App, type Ctx, body, fail, id, limit, me, pick, text, verified } from "./lib";
import { blocked } from "./bookings";
import { visible } from "./companions";
import { note, openThread } from "./money";

type Thread = { id: string; customer_id: string; companion_id: string };
export const chat = new Hono<App>();

async function mine(c: Ctx, threadId: string) {
  const u = me(c);
  const t = await c.env.DB.prepare("SELECT id, customer_id, companion_id FROM threads WHERE id = ?1 AND (customer_id = ?2 OR companion_id = ?2)").bind(threadId, u.id).first<Thread>();
  if (!t) fail(404, "We can't find that chat.");
  return { u, t, other: t.customer_id === u.id ? t.companion_id : t.customer_id, seen: t.customer_id === u.id ? "customer_seen" : "companion_seen" };
}

chat.get("/threads", async (c) => {
  const u = me(c);
  const r = await c.env.DB.prepare(
    `SELECT t.id, o.id other_id, o.name, (t.customer_id = ?1) customer, (SELECT id FROM photos WHERE user_id = o.id AND t.customer_id = ?1 ORDER BY position LIMIT 1) photo, t.last_at at,
       m.body last, (m.sender_id IS NOT ?1 AND m.id > CASE WHEN t.customer_id = ?1 THEN t.customer_seen ELSE t.companion_seen END) unread
     FROM threads t JOIN users o ON o.id = CASE WHEN t.customer_id = ?1 THEN t.companion_id ELSE t.customer_id END
     LEFT JOIN messages m ON m.id = (SELECT MAX(id) FROM messages WHERE thread_id = t.id)
     WHERE t.customer_id = ?1 OR t.companion_id = ?1 ORDER BY t.last_at DESC LIMIT 100`,
  ).bind(u.id).all();
  return c.json({ threads: r.results });
});

chat.post("/threads", async (c) => {
  const u = verified(c);
  const other = text((await body(c)).companion, "a person", 40);
  if (other === u.id) fail(400, "You can't message yourself.");
  const live = await c.env.DB.prepare(`SELECT p.accepts, u.sample FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = ? AND ${visible(c.env)}`).bind(other).first<{ accepts: string; sample: number }>();
  if (!live || (await blocked(c.env, u.id, other))) fail(404, "This profile isn't available.");
  if (live.accepts !== "anyone" && live.accepts !== u.gender) fail(403, `This person only hears from ${live.accepts === "woman" ? "women" : "men"}.`);
  await limit(c.env, `thread:${u.id}`, 20, 24 * 3600);
  const thread = await openThread(c.env, u.id, other);
  if (live.sample && !(await c.env.DB.prepare("SELECT 1 FROM messages WHERE thread_id = ?").bind(thread).first())) await note(c.env, u.id, other, "This is a sample profile, so nobody will answer.");
  return c.json({ id: thread });
});

chat.get("/threads/:id", async (c) => {
  const { u, t, other, seen } = await mine(c, c.req.param("id"));
  const after = Number(c.req.query("after") ?? 0) || 0;
  const r = await c.env.DB.prepare("SELECT * FROM (SELECT id, sender_id, body, created_at at FROM messages WHERE thread_id = ? AND id > ? ORDER BY id DESC LIMIT 200) ORDER BY id")
    .bind(t.id, after).all<{ id: number; sender_id: string | null; body: string; at: number }>();
  const last = r.results.at(-1);
  if (last) await c.env.DB.prepare(`UPDATE threads SET ${seen} = MAX(${seen}, ?) WHERE id = ?`).bind(last.id, t.id).run();
  const next = await c.env.DB.prepare(
    "SELECT id, title, starts_at startsAt, status, total FROM bookings WHERE customer_id = ? AND companion_id = ? AND status IN ('requested','accepted') ORDER BY starts_at LIMIT 1",
  ).bind(t.customer_id, t.companion_id).first();
  return c.json({ messages: r.results.map((m) => ({ id: m.id, from: m.sender_id === null ? "note" : m.sender_id === u.id ? "me" : "them", body: m.body, at: m.at })), booking: next, closed: await blocked(c.env, u.id, other) });
});

chat.post("/threads/:id", async (c) => {
  const { u, t, other } = await mine(c, c.req.param("id"));
  verified(c);
  const message = text((await body(c)).body, "a message", 1000);
  if (await blocked(c.env, u.id, other)) fail(403, "You can't message this person.");
  await limit(c.env, `msg:${u.id}`, 40, 60);
  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO messages (thread_id, sender_id, body, created_at) VALUES (?,?,?,?)").bind(t.id, u.id, message, now),
    c.env.DB.prepare("UPDATE threads SET last_at = ? WHERE id = ?").bind(now, t.id),
  ]);
  return c.json({ ok: true });
});

chat.post("/reports", async (c) => {
  const u = me(c);
  const b = await body(c);
  const other = text(b.user, "a person", 40), reason = pick(b.reason, REPORT_REASONS, "a reason"), details = text(b.details ?? "", "the details", 1000, 0);
  if (other === u.id || !(await c.env.DB.prepare("SELECT 1 FROM users WHERE id = ?").bind(other).first())) fail(404, "We can't find that person.");
  await limit(c.env, `report:${u.id}`, 10, 24 * 3600);
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO reports (id, reporter_id, reported_id, reason, details, created_at) VALUES (?,?,?,?,?,?)").bind(id(), u.id, other, reason, details, Date.now()),
    c.env.DB.prepare("INSERT INTO blocks (blocker_id, blocked_id) VALUES (?,?) ON CONFLICT DO NOTHING").bind(u.id, other),
  ]);
  return c.json({ ok: true });
});
