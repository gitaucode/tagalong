import { fail, hmac512, same } from "./lib";

const API = "https://api.paystack.co";

/** With no key set, a test build uses a pretend checkout so the whole flow can be tried. */
export const pretending = (env: Env) => !env.PAYSTACK_SECRET_KEY && env.APP_ENV !== "live";

async function call<T>(env: Env, method: string, path: string, data?: unknown): Promise<T> {
  const key = env.PAYSTACK_SECRET_KEY;
  if (!key) fail(503, "Payments aren't set up yet.");
  if (!key.startsWith("sk_test_") && !(env.APP_ENV === "live" && env.ALLOW_LIVE_PAYMENTS === "yes")) fail(503, "Live payments are switched off.");
  const res = await fetch(API + path, {
    method,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(20_000),
  });
  const out = (await res.json().catch(() => null)) as { status?: boolean; message?: string; data?: T } | null;
  if (!res.ok || !out?.status) {
    console.error(JSON.stringify({ event: "paystack_error", path: path.split("/")[1], http: res.status, message: out?.message }));
    fail(502, "The payment service didn't accept that. Please try again.");
  }
  return out.data as T;
}

// Paystack counts in cents, so every amount is multiplied by 100.
export const startCharge = (env: Env, p: { email: string; total: number; ref: string; bookingId: string }) =>
  call<{ authorization_url: string }>(env, "POST", "/transaction/initialize", {
    email: p.email, amount: p.total * 100, currency: "KES", reference: p.ref,
    callback_url: `${env.APP_URL}/bookings/${p.bookingId}`, channels: ["mobile_money", "card"],
    metadata: { booking_id: p.bookingId },
  });

export const checkCharge = (env: Env, ref: string) =>
  call<{ status: string; amount: number; currency: string }>(env, "GET", `/transaction/verify/${encodeURIComponent(ref)}`);

export const refundCharge = (env: Env, ref: string) => call<{ status: string }>(env, "POST", "/refund", { transaction: ref });

// Paystack lists MPESA as the bank code for wallets. Confirm the recipient type with them before going live.
export const addRecipient = (env: Env, name: string, phone: string) =>
  call<{ recipient_code: string }>(env, "POST", "/transferrecipient", { type: "mobile_money", name, account_number: phone, bank_code: "MPESA", currency: "KES" });

export const sendPayout = (env: Env, p: { recipient: string; amount: number; ref: string }) =>
  call<{ status: string }>(env, "POST", "/transfer", { source: "balance", recipient: p.recipient, amount: p.amount * 100, currency: "KES", reference: p.ref, reason: "Tagalong booking" });

/** True if a webhook really came from Paystack. Handles the newer signature and the older one. */
export async function fromPaystack(env: Env, headers: Headers, raw: string) {
  const signed = headers.get("paystack-signature");
  if (signed && env.PAYSTACK_WEBHOOK_SECRET) {
    const parts = signed.split(",").map((p) => p.trim());
    const t = parts.find((p) => p.startsWith("t="))?.slice(2) ?? "";
    if (!/^\d+$/.test(t) || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
    const want = await hmac512(env.PAYSTACK_WEBHOOK_SECRET, `${t}.${raw}`);
    for (const p of parts) if (p.startsWith("v1=") && (await same(p.slice(p.lastIndexOf(":") + 1), want))) return true;
    return false;
  }
  const old = headers.get("x-paystack-signature");
  return !!old && !!env.PAYSTACK_SECRET_KEY && same(old, await hmac512(env.PAYSTACK_SECRET_KEY, raw));
}
