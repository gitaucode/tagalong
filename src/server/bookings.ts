import { Hono } from "hono";
import { DISPUTE_REASONS, HOURS_MAX, OFFERS, PAYOUT_DELAY_HOURS, type Kind, eatTime, feeOf } from "../shared";
import { type App, type Ctx, HOUR, body, fail, id, limit, mail, me, pick, text, verified, whole } from "./lib";
import { type Booking, UNPAID_MINUTES, accept, cancel, confirmPayment, decline, getBooking, note, paid } from "./money";
import { pretending, startCharge } from "./paystack";
import { freeTimes } from "./companions";

export const bookings = new Hono<App>();

async function mine(c: Ctx, bookingId: string) {
  const u = me(c);
  const b = await getBooking(c.env, bookingId);
  if (!b || (b.customer_id !== u.id && b.companion_id !== u.id)) fail(404, "We can't find that booking.");
  return { u, b, role: b.customer_id === u.id ? ("customer" as const) : ("companion" as const) };
}
export const blocked = async (env: Env, a: string, b: string) =>
  !!(await env.DB.prepare("SELECT 1 FROM blocks WHERE (blocker_id = ?1 AND blocked_id = ?2) OR (blocker_id = ?2 AND blocked_id = ?1)").bind(a, b).first());

async function checkout(c: Ctx, b: Pick<Booking, "id" | "pay_ref" | "total">, email: string) {
  if (pretending(c.env)) return `/bookings/${b.id}?pretend=1`;
  const url = (await startCharge(c.env, { email, total: b.total, ref: b.pay_ref, bookingId: b.id })).authorization_url;
  await c.env.DB.prepare("UPDATE bookings SET pay_url = ? WHERE id = ?").bind(url, b.id).run();
  return url;
}

bookings.post("/bookings", async (c) => {
  const u = verified(c);
  await limit(c.env, `book:${u.id}`, 10, 3600);
  const b = await body(c);
  const companion = text(b.companion, "a person", 40);
  if (companion === u.id) fail(400, "You can't book yourself.");
  const p = await c.env.DB.prepare(
    "SELECT p.price, p.kind, p.mode, p.accepts FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = ? AND p.status = 'live' AND u.id_status = 'approved' AND u.banned_at IS NULL",
  ).bind(companion).first<{ price: number; kind: Kind; mode: string; accepts: string }>();
  if (!p || (await blocked(c.env, u.id, companion))) fail(404, "This profile isn't available.");
  if (p.accepts !== "anyone" && p.accepts !== u.gender) fail(403, `This person only accepts bookings from ${p.accepts === "woman" ? "women" : "men"}.`);
  const offer = OFFERS[p.kind].find(([t]) => t === b.offer) ?? fail(400, "Please choose what to book.");
  const mode = pick(b.mode, ["person", "online"], "in person or online");
  if (p.mode !== "both" && p.mode !== mode) fail(400, "That way of meeting isn't offered.");
  const hours = whole(b.hours, 1, HOURS_MAX, "Hours");
  const day = text(b.day, "a day", 10), time = text(b.time, "a time", 5);
  const place = mode === "person" ? text(b.place, "a public place to meet", 200, 3) : "";
  const extra = text(b.note ?? "", "your note", 500, 0);
  const free = (await freeTimes(c.env, companion, hours)).find((d) => d.day === day)?.times.includes(time);
  if (!free) fail(409, "That time was just taken. Please pick another.");
  const now = Date.now(), start = eatTime(day, time), end = start + hours * HOUR, total = p.price * hours;
  const row = { id: id(), pay_ref: `bk-${id()}`, total };
  // The overlap check is part of the insert, so two people can't take the same slot at once.
  const r = await c.env.DB.prepare(
    `INSERT INTO bookings (id, customer_id, companion_id, title, mode, place, note, starts_at, ends_at, hours, price, total, fee, status, pay_ref, created_at)
     SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,'unpaid',?14,?15 WHERE NOT EXISTS (
       SELECT 1 FROM bookings WHERE companion_id = ?3 AND starts_at < ?9 AND ends_at > ?8 AND (status IN ('requested','accepted') OR (status = 'unpaid' AND created_at > ?16)))`,
  ).bind(row.id, u.id, companion, offer[0], mode, place, extra, start, end, hours, p.price, total, feeOf(total), row.pay_ref, now, now - UNPAID_MINUTES * 60_000).run();
  if (!r.meta.changes) fail(409, "That time was just taken. Please pick another.");
  try {
    return c.json({ id: row.id, payAt: await checkout(c, row, u.email) });
  } catch (e) {
    await c.env.DB.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status = 'unpaid'").bind(row.id).run();
    throw e;
  }
});

const LIST = `SELECT b.*, o.name other_name, o.id other_id, (SELECT id FROM photos WHERE user_id = o.id ORDER BY position LIMIT 1) other_photo,
  EXISTS (SELECT 1 FROM reviews WHERE booking_id = b.id) reviewed,
  (SELECT json_object('reason', reason, 'details', details, 'outcome', outcome, 'note', outcome_note) FROM disputes WHERE booking_id = b.id) dispute
  FROM bookings b JOIN users o ON o.id = CASE WHEN b.customer_id = ?1 THEN b.companion_id ELSE b.customer_id END`;
type Listed = Booking & { other_name: string; other_id: string; other_photo: string | null; reviewed: number; dispute: string | null };
const view = (b: Listed, userId: string) => {
  const role = b.customer_id === userId ? "customer" : "companion";
  return {
    id: b.id, role, title: b.title, mode: b.mode, place: b.place, note: b.note, callLink: b.status === "accepted" || b.status === "done" ? b.call_link : "", startsAt: b.starts_at, endsAt: b.ends_at, hours: b.hours, price: b.price, total: b.total,
    status: b.status, refund: b.refund_status, other: { id: b.other_id, name: b.other_name, photo: role === "customer" ? b.other_photo : null }, reviewed: !!b.reviewed, dispute: b.dispute ? JSON.parse(b.dispute) : null,
    ...(role === "companion" ? { fee: b.fee, payout: b.payout_status, payoutDueAt: b.payout_due_at } : {}),
  };
};

bookings.get("/bookings", async (c) => {
  const u = me(c);
  const r = await c.env.DB.prepare(`${LIST} WHERE b.customer_id = ?1 OR (b.companion_id = ?1 AND b.paid_at IS NOT NULL) ORDER BY b.starts_at DESC LIMIT 200`).bind(u.id).all<Listed>();
  return c.json({ bookings: r.results.map((b) => view(b, u.id)) });
});

bookings.get("/bookings/:id", async (c) => {
  const { u, b, role } = await mine(c, c.req.param("id"));
  // Back from Paystack before the webhook arrived: ask directly.
  if (b.status === "unpaid" && role === "customer" && !pretending(c.env)) await confirmPayment(c.env, b).catch(() => false);
  const fresh = (await c.env.DB.prepare(`${LIST} WHERE b.id = ?2`).bind(u.id, b.id).first<Listed>())!;
  if (role === "companion" && !fresh.paid_at) fail(404, "We can't find that booking.");
  return c.json({ booking: view(fresh, u.id), pretend: pretending(c.env) });
});

bookings.post("/bookings/:id/pay", async (c) => {
  const { u, b, role } = await mine(c, c.req.param("id"));
  if (role !== "customer" || b.status !== "unpaid") fail(409, "This booking can't be paid for now.");
  if (!pretending(c.env) && (await confirmPayment(c.env, b))) return c.json({ payAt: null });
  // Go back to the same checkout. A second one could let somebody pay twice.
  if (b.pay_url) return c.json({ payAt: b.pay_url });
  return c.json({ payAt: await checkout(c, b, u.email) });
});
// Only exists while no Paystack key is set.
bookings.post("/bookings/:id/pretend-pay", async (c) => {
  if (!pretending(c.env)) fail(404, "Not found.");
  const { b, role } = await mine(c, c.req.param("id"));
  if (role !== "customer") fail(403, "Only the customer can pay.");
  await paid(c.env, b.pay_ref);
  return c.json({ ok: true });
});

bookings.post("/bookings/:id/:answer{accept|decline}", async (c) => {
  const { b, role } = await mine(c, c.req.param("id"));
  if (role !== "companion") fail(403, "Only the person being booked can answer.");
  const ok = c.req.param("answer") === "accept" ? await accept(c.env, b) : await decline(c.env, b);
  if (!ok) fail(409, "This request has already been answered or has ended.");
  return c.json({ ok: true });
});
bookings.post("/bookings/:id/cancel", async (c) => {
  const { b, role } = await mine(c, c.req.param("id"));
  if (!["unpaid", "requested", "accepted"].includes(b.status) || (role === "companion" && b.status !== "accepted") || !(await cancel(c.env, b, role))) fail(409, "This booking can't be cancelled now.");
  return c.json({ ok: true });
});
bookings.put("/bookings/:id/link", async (c) => {
  const { b, role } = await mine(c, c.req.param("id"));
  if (role !== "companion" || b.status !== "accepted" || b.mode !== "online") fail(409, "You can add a link once an online booking is accepted.");
  const link = text((await body(c)).link, "a link", 300);
  if (!/^https:\/\/[^\s"'<>]+$/.test(link)) fail(400, "Please paste a full link that starts with https://");
  await c.env.DB.prepare("UPDATE bookings SET call_link = ? WHERE id = ?").bind(link, b.id).run();
  await note(c.env, b.customer_id, b.companion_id, "The call link is ready. You'll find it on your booking page.");
  return c.json({ ok: true });
});

bookings.post("/bookings/:id/review", async (c) => {
  const { u, b, role } = await mine(c, c.req.param("id"));
  if (role !== "customer" || b.status !== "done") fail(409, "You can leave a review once the booking has happened.");
  const data = await body(c);
  await c.env.DB.prepare("INSERT INTO reviews (booking_id, companion_id, customer_id, rating, body, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING")
    .bind(b.id, b.companion_id, u.id, whole(data.rating, 1, 5, "Stars"), text(data.body ?? "", "your review", 500, 0), Date.now()).run();
  return c.json({ ok: true });
});

bookings.post("/bookings/:id/problem", async (c) => {
  const { u, b, role } = await mine(c, c.req.param("id"));
  const now = Date.now();
  if (role !== "customer" || !(b.status === "done" || b.status === "accepted") || now < b.starts_at) fail(409, "You can report a problem once the booking has started.");
  if (now > b.ends_at + PAYOUT_DELAY_HOURS * HOUR) fail(409, `The ${PAYOUT_DELAY_HOURS} hours for reporting a problem have passed.`);
  const data = await body(c);
  const reason = pick(data.reason, DISPUTE_REASONS, "what went wrong"), details = text(data.details, "what happened", 2000, 10);
  // Hold the payout and record the problem together, so the money can't leave in between.
  const [, held] = await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO disputes (id, booking_id, opened_by, reason, details, created_at) SELECT ?1,?2,?3,?4,?5,?6 WHERE EXISTS (SELECT 1 FROM bookings WHERE id = ?2 AND payout_status IN ('none','waiting','ready')) ON CONFLICT DO NOTHING").bind(id(), b.id, u.id, reason, details, now),
    c.env.DB.prepare("UPDATE bookings SET payout_status = 'on_hold' WHERE id = ? AND payout_status IN ('none','waiting','ready')").bind(b.id),
  ]);
  if (!held!.meta.changes) fail(409, "This booking already has a report, or its payout has gone out. Please contact support.");
  await note(c.env, b.customer_id, b.companion_id, "A problem was reported. The payout is paused while our team looks into it.");
  for (const to of c.env.ADMIN_EMAILS.split(",").map((s) => s.trim()).filter(Boolean)) c.executionCtx.waitUntil(mail(c.env, to, "A problem was reported", `${reason}\n${c.env.APP_URL}/admin`));
  return c.json({ ok: true });
});
