import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { account, isAdmin, whoIs } from "./account";
import { admin } from "./admin";
import { bookings } from "./bookings";
import { chat } from "./chat";
import { companions, media } from "./companions";
import { type App, fail } from "./lib";
import { confirmPayment, tidy } from "./money";
import { fromPaystack } from "./paystack";
import { addSamples } from "./samples";

const app = new Hono<App>();

app.onError((e, c) => {
  if (e instanceof HTTPException) return c.json({ error: e.message }, e.status);
  console.error(JSON.stringify({ event: "crash", path: c.req.path, error: e instanceof Error ? e.stack : String(e) }));
  return c.json({ error: "Something went wrong on our side. Please try again." }, 500);
});
app.notFound((c) => c.json({ error: "Not found." }, 404));

// Paystack tells us about payments here. It has no login, so the signature is the check.
app.post("/api/paystack/webhook", async (c) => {
  const raw = await c.req.text();
  if (raw.length > 200_000 || !(await fromPaystack(c.env, c.req.raw.headers, raw))) return c.text("no", 401);
  const e = JSON.parse(raw) as { event: string; data: { reference?: string; transaction_reference?: string } };
  const db = c.env.DB;
  if (e.event === "charge.success" && e.data.reference) {
    const b = await db.prepare("SELECT pay_ref, total FROM bookings WHERE pay_ref = ?").bind(e.data.reference).first<{ pay_ref: string; total: number }>();
    if (b) await confirmPayment(c.env, b);
  } else if (e.event === "refund.processed" || e.event === "refund.failed") {
    await db.prepare("UPDATE bookings SET refund_status = ? WHERE pay_ref = ? AND refund_status = 'sent'").bind(e.event === "refund.processed" ? "done" : "failed", e.data.transaction_reference ?? e.data.reference ?? "").run();
  } else if (e.event === "transfer.success") {
    await db.prepare("UPDATE bookings SET payout_status = 'paid' WHERE payout_ref = ? AND payout_status = 'sending'").bind(e.data.reference ?? "").run();
  } else if (e.event === "transfer.failed" || e.event === "transfer.reversed") {
    // The money came back, so the next try needs a new reference.
    await db.prepare("UPDATE bookings SET payout_status = 'failed', payout_ref = NULL WHERE payout_ref = ?").bind(e.data.reference ?? "").run();
  }
  return c.text("ok");
});

app.use("*", async (c, next) => {
  // Changes must come from our own pages, not from another site.
  if (!["GET", "HEAD"].includes(c.req.method)) {
    const origin = c.req.header("origin");
    if (origin !== new URL(c.req.url).origin) fail(403, "That request didn't come from Tagalong.");
  }
  const user = await whoIs(c);
  c.set("user", user);
  c.set("admin", isAdmin(c.env, user));
  await next();
  if (c.req.path.startsWith("/api/")) c.header("cache-control", "no-store");
});

app.route("/api/admin", admin);
app.route("/api", account);
app.route("/api", companions);
app.route("/api", bookings);
app.route("/api", chat);
app.route("/media", media);

export default {
  fetch: app.fetch,
  async scheduled(event, env) { await addSamples(env); await tidy(env, event.scheduledTime); },
} satisfies ExportedHandler<Env>;
