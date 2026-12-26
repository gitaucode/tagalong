// Moves bookings and money from one step to the next. Every step is a guarded
// UPDATE, so running it twice (a repeated webhook, two cron runs) changes nothing.
import { PAYOUT_DELAY_HOURS, FREE_CANCEL_HOURS, kes } from "../shared";
import { HOUR, id, mail } from "./lib";
import { addRecipient, checkCharge, pretending, refundCharge, sendPayout } from "./paystack";

export type Booking = {
  id: string; customer_id: string; companion_id: string; title: string; mode: "person" | "online"; place: string; note: string; call_link: string;
  starts_at: number; ends_at: number; hours: number; price: number; total: number; fee: number;
  status: "unpaid" | "requested" | "accepted" | "done" | "expired" | "declined" | "cancelled";
  pay_ref: string; pay_url: string | null; paid_at: number | null; refund_status: "none" | "needed" | "sent" | "done" | "failed";
  payout_status: "none" | "waiting" | "on_hold" | "ready" | "sending" | "paid" | "failed" | "cancelled";
  payout_due_at: number | null; payout_ref: string | null; created_at: number;
};

export const UNPAID_MINUTES = 20;
export const ANSWER_HOURS = 24;

export const getBooking = (env: Env, bookingId: string) => env.DB.prepare("SELECT * FROM bookings WHERE id = ?").bind(bookingId).first<Booking>();
const emailOf = async (env: Env, userId: string) => (await env.DB.prepare("SELECT email FROM users WHERE id = ?").bind(userId).first<{ email: string }>())?.email;
export const when = (at: number) => new Date(at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", weekday: "short", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** Adds a note from the app to the two people's chat, creating the chat if needed. */
export async function note(env: Env, customer: string, companion: string, message: string) {
  const now = Date.now();
  const thread = await openThread(env, customer, companion);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO messages (thread_id, sender_id, body, created_at) VALUES (?, NULL, ?, ?)").bind(thread, message, now),
    env.DB.prepare("UPDATE threads SET last_at = ? WHERE id = ?").bind(now, thread),
  ]);
}
export async function openThread(env: Env, customer: string, companion: string) {
  await env.DB.prepare("INSERT INTO threads (id, customer_id, companion_id, last_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING").bind(id(), customer, companion, Date.now()).run();
  return (await env.DB.prepare("SELECT id FROM threads WHERE customer_id = ? AND companion_id = ?").bind(customer, companion).first<{ id: string }>())!.id;
}

/** Called when a payment is confirmed. A payment that comes too late is sent back. */
export async function paid(env: Env, ref: string) {
  const now = Date.now();
  const b = await env.DB.prepare(
    "UPDATE bookings SET status = 'requested', paid_at = ?1 WHERE pay_ref = ?2 AND status = 'unpaid' AND starts_at > ?1 RETURNING *",
  ).bind(now, ref).first<Booking>();
  if (b) {
    await note(env, b.customer_id, b.companion_id, `New request: ${b.title}, ${when(b.starts_at)}. Waiting for an answer.`);
    // Sample people say yes by themselves, so the whole flow can be tried on a test site.
    if (await env.DB.prepare("SELECT 1 FROM users WHERE id = ? AND sample = 1").bind(b.companion_id).first()) return void (await accept(env, b));
    const to = await emailOf(env, b.companion_id);
    if (to) await mail(env, to, "You have a new booking request", `${b.title}, ${when(b.starts_at)}, ${kes(b.total)}.\nPlease accept or decline it within ${ANSWER_HOURS} hours: ${env.APP_URL}/bookings/${b.id}`);
    return;
  }
  const late = await env.DB.prepare(
    `UPDATE bookings SET paid_at = ?1, refund_status = 'needed', status = CASE status WHEN 'unpaid' THEN 'expired' ELSE status END
     WHERE pay_ref = ?2 AND paid_at IS NULL RETURNING id`,
  ).bind(now, ref).first<{ id: string }>();
  if (late) await refund(env, late.id);
}

/** Asks Paystack whether a booking was paid, and for the right amount. */
export async function confirmPayment(env: Env, b: Pick<Booking, "pay_ref" | "total">) {
  const charge = await checkCharge(env, b.pay_ref);
  if (charge.status !== "success") return false;
  if (charge.currency !== "KES" || charge.amount !== b.total * 100) {
    console.error(JSON.stringify({ event: "amount_mismatch", ref: b.pay_ref }));
    return false;
  }
  await paid(env, b.pay_ref);
  return true;
}

export async function refund(env: Env, bookingId: string) {
  const b = await env.DB.prepare(
    "UPDATE bookings SET refund_status = 'sent' WHERE id = ? AND paid_at IS NOT NULL AND refund_status IN ('needed','failed') RETURNING *",
  ).bind(bookingId).first<Booking>();
  if (!b) return;
  let next: Booking["refund_status"] = "sent";
  try {
    if (pretending(env)) next = "done";
    else if ((await refundCharge(env, b.pay_ref)).status === "processed") next = "done";
  } catch {
    next = "failed"; // Shown to admins, who can try again.
  }
  if (next !== "sent") await env.DB.prepare("UPDATE bookings SET refund_status = ? WHERE id = ? AND refund_status = 'sent'").bind(next, bookingId).run();
}

export async function payOut(env: Env, bookingId: string) {
  const b = await env.DB.prepare(
    "UPDATE bookings SET payout_status = 'sending', payout_ref = COALESCE(payout_ref, ?1) WHERE id = ?2 AND payout_status IN ('ready','failed') AND refund_status = 'none' RETURNING *",
  ).bind(`po-${id()}`, bookingId).first<Booking>();
  if (!b) return;
  let next: Booking["payout_status"] = "sending";
  try {
    if (pretending(env)) next = "paid";
    else {
      const p = await env.DB.prepare("SELECT p.payout_phone, p.recipient_code, u.name FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = ?")
        .bind(b.companion_id).first<{ payout_phone: string; recipient_code: string | null; name: string }>();
      if (!p?.payout_phone) throw new Error("no payout number");
      let recipient = p.recipient_code;
      if (!recipient) {
        recipient = (await addRecipient(env, p.name, p.payout_phone)).recipient_code;
        await env.DB.prepare("UPDATE profiles SET recipient_code = ? WHERE user_id = ?").bind(recipient, b.companion_id).run();
      }
      const sent = await sendPayout(env, { recipient, amount: b.total - b.fee, ref: b.payout_ref! });
      if (sent.status === "success") next = "paid";
      else if (sent.status === "otp" || sent.status === "failed") next = "failed";
    }
  } catch (e) {
    console.error(JSON.stringify({ event: "payout_failed", booking: bookingId, error: String(e) }));
    next = "failed";
  }
  if (next !== "sending") await env.DB.prepare("UPDATE bookings SET payout_status = ? WHERE id = ? AND payout_status = 'sending'").bind(next, bookingId).run();
}

export async function accept(env: Env, b: Booking) {
  const r = await env.DB.prepare("UPDATE bookings SET status = 'accepted' WHERE id = ? AND status = 'requested' AND starts_at > ?").bind(b.id, Date.now()).run();
  if (!r.meta.changes) return false;
  await note(env, b.customer_id, b.companion_id, `Booking accepted: ${b.title}, ${when(b.starts_at)}.`);
  const to = await emailOf(env, b.customer_id);
  if (to) await mail(env, to, "Your booking was accepted", `${b.title}, ${when(b.starts_at)}.\nDetails: ${env.APP_URL}/bookings/${b.id}`);
  return true;
}

export async function decline(env: Env, b: Booking) {
  const r = await env.DB.prepare("UPDATE bookings SET status = 'declined', refund_status = 'needed' WHERE id = ? AND status = 'requested'").bind(b.id).run();
  if (!r.meta.changes) return false;
  await refund(env, b.id);
  await note(env, b.customer_id, b.companion_id, "Request declined. The payment is being refunded in full.");
  const to = await emailOf(env, b.customer_id);
  if (to) await mail(env, to, "Your booking wasn't accepted", `${b.title}, ${when(b.starts_at)}, isn't possible this time. We're refunding ${kes(b.total)} in full.`);
  return true;
}

/** Full refund if the companion cancels, or the customer does it early enough. Otherwise the companion is still paid. */
export async function cancel(env: Env, b: Booking, by: "customer" | "companion") {
  const now = Date.now();
  if (b.status === "unpaid") {
    return !!(await env.DB.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status = 'unpaid'").bind(b.id).run()).meta.changes;
  }
  const free = by === "companion" || b.status === "requested" || b.starts_at - now >= FREE_CANCEL_HOURS * HOUR;
  const r = await env.DB.prepare(
    `UPDATE bookings SET status = 'cancelled', refund_status = ?1, payout_status = ?2, payout_due_at = ?3
     WHERE id = ?4 AND status = ?5 AND starts_at > ?6`,
  ).bind(free ? "needed" : "none", free ? "none" : "waiting", free ? null : b.ends_at + PAYOUT_DELAY_HOURS * HOUR, b.id, b.status, now).run();
  if (!r.meta.changes) return false;
  if (free) await refund(env, b.id);
  await note(env, b.customer_id, b.companion_id, `Booking cancelled by the ${by}. ${free ? "The payment is being refunded in full." : `It was less than ${FREE_CANCEL_HOURS} hours before the start, so there's no refund.`}`);
  const to = await emailOf(env, by === "customer" ? b.companion_id : b.customer_id);
  if (to) await mail(env, to, "A booking was cancelled", `${b.title}, ${when(b.starts_at)}, was cancelled.${by === "companion" ? ` We're refunding ${kes(b.total)} in full.` : ""}`);
  return true;
}

/** Runs every ten minutes. */
export async function tidy(env: Env, now = Date.now()) {
  const db = env.DB;
  // Checkouts that were started but not finished. Ask Paystack first, in case the webhook got lost.
  const stale = await db.prepare("SELECT * FROM bookings WHERE status = 'unpaid' AND created_at < ? LIMIT 50").bind(now - UNPAID_MINUTES * 60_000).all<Booking>();
  for (const b of stale.results) {
    let done = false;
    if (!pretending(env)) done = await confirmPayment(env, b).catch(() => false);
    if (!done) await db.prepare("UPDATE bookings SET status = 'expired' WHERE id = ? AND status = 'unpaid'").bind(b.id).run();
  }
  // Requests nobody answered in time.
  const silent = await db.prepare(
    "UPDATE bookings SET status = 'expired', refund_status = 'needed' WHERE status = 'requested' AND (starts_at <= ?1 OR paid_at < ?2) RETURNING *",
  ).bind(now, now - ANSWER_HOURS * HOUR).all<Booking>();
  for (const b of silent.results) await note(env, b.customer_id, b.companion_id, "There was no answer in time, so this request has ended. The payment is being refunded in full.");
  // Bookings that have now happened: start the 48 hours.
  await db.prepare(
    `UPDATE bookings SET status = 'done',
       payout_status = CASE payout_status WHEN 'none' THEN 'waiting' ELSE payout_status END,
       payout_due_at = ends_at + ?1 WHERE status = 'accepted' AND ends_at <= ?2`,
  ).bind(PAYOUT_DELAY_HOURS * HOUR, now).run();
  // 48 hours passed with no open problem.
  await db.prepare(
    `UPDATE bookings SET payout_status = 'ready' WHERE payout_status = 'waiting' AND payout_due_at <= ?
       AND NOT EXISTS (SELECT 1 FROM disputes d WHERE d.booking_id = bookings.id AND d.resolved_at IS NULL)`,
  ).bind(now).run();
  const owed = await db.prepare("SELECT id FROM bookings WHERE refund_status = 'needed' LIMIT 50").all<{ id: string }>();
  for (const b of owed.results) await refund(env, b.id);
  if (env.PAYOUT_MODE === "auto") {
    const ready = await db.prepare("SELECT id FROM bookings WHERE payout_status = 'ready' LIMIT 50").all<{ id: string }>();
    for (const b of ready.results) await payOut(env, b.id);
  }
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    db.prepare("DELETE FROM login_codes WHERE expires_at < ?").bind(now),
    db.prepare("DELETE FROM rate_limits WHERE resets_at < ?").bind(now),
  ]);
}
