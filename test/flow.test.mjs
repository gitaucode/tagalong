// Runs the real server against a throwaway database and a stand-in for Paystack.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { after, before, test } from "node:test";
import { build } from "esbuild";
import { Miniflare, Response as MfResponse, convertV4MiniflareOptions } from "miniflare";

const HOUR = 3600_000, ORIGIN = "http://localhost";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(1)]);
const bundle = (await build({ entryPoints: ["src/server/index.ts"], bundle: true, format: "esm", write: false, target: "es2022" })).outputFiles[0].text;

async function start(vars = {}, outbound = () => new MfResponse("offline", { status: 500 })) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: [{ type: "ESModule", path: "index.js", contents: bundle }], compatibilityDate: "2026-06-01",
    d1Databases: ["DB"], r2Buckets: ["FILES"], outboundService: outbound,
    bindings: { APP_ENV: "local", ALLOW_LIVE_PAYMENTS: "no", PAYOUT_MODE: "manual", APP_URL: ORIGIN, MAIL_FROM: "", ADMIN_EMAILS: "boss@test.co", ...vars },
  }));
  const db = await mf.getD1Database("DB");
  for (const f of readdirSync("migrations").sort())
    for (const s of readFileSync(`migrations/${f}`, "utf8").replace(/--.*$/gm, "").split(";")) if (s.trim()) await db.prepare(s).run();
  const files = await mf.getR2Bucket("FILES");
  const as = (cookie = "") => async (method, path, data, extra = {}) => {
    const raw = data instanceof Uint8Array;
    const r = await mf.dispatchFetch(ORIGIN + path, { method, headers: { origin: ORIGIN, cookie, "content-type": raw ? "application/octet-stream" : "application/json", ...extra }, body: data === undefined ? undefined : raw ? data : JSON.stringify(data) });
    const type = r.headers.get("content-type") ?? "";
    return { status: r.status, cookie: r.headers.get("set-cookie"), headers: r.headers, body: type.includes("json") ? await r.json() : await r.text() };
  };
  const login = async (email) => {
    const { body } = await as()("POST", "/api/login/code", { email });
    const r = await as()("POST", "/api/login", { email, code: body.code });
    assert.equal(r.status, 200);
    return as(r.cookie.split(";")[0]);
  };
  const cron = async (at) => (await mf.getWorker()).scheduled({ scheduledTime: new Date(at), cron: "* * * * *" });
  return { mf, db, files, as, login, cron };
}
const idOf = async (u) => (await u("GET", "/api/me")).body.user.id;
const ok = (r) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
async function verify(app, boss, u, name, gender, dob = "1995-05-05") {
  ok(await u("POST", "/api/me/details", { name, gender, dob }));
  ok(await u("PUT", "/api/me/id/card", JPEG)); ok(await u("PUT", "/api/me/id/selfie", JPEG)); ok(await u("POST", "/api/me/id/send"));
  ok(await boss("POST", `/api/admin/id/${await idOf(u)}`, { approve: true }));
}
const PROFILE = { city: "Nairobi", kind: "city", headline: "I know the good corners.", about: "I have lived here all my life and love showing people around.", languages: "English", price: 2000, mode: "both", accepts: "anyone", days: [0, 1, 2, 3, 4, 5, 6], payoutPhone: "0712 345 678" };
async function goLive(boss, u, change = {}) {
  ok(await u("PUT", "/api/profile", { ...PROFILE, ...change })); ok(await u("POST", "/api/profile/photos", JPEG)); ok(await u("POST", "/api/profile/status", { status: "pending" }));
  ok(await boss("POST", `/api/admin/profile/${await idOf(u)}`, { approve: true }));
}
async function slot(u, companion, hours = 2, index = 2) {
  const days = ok(await u("GET", `/api/companions/${companion}/times?hours=${hours}`)).days.filter((d) => d.times.length);
  return { day: days[index].day, time: days[index].times[0] };
}
const order = async (u, companion, at) => u("POST", "/api/bookings", { companion, offer: "Quick look around", mode: "person", hours: 2, place: "Java House, Kimathi Street", note: "", ...(at ?? (await slot(u, companion))) });

let app, boss, amy, ben, cat, amyId;
before(async () => {
  app = await start();
  boss = await app.login("boss@test.co"); amy = await app.login("amy@test.co"); ben = await app.login("ben@test.co"); cat = await app.login("cat@test.co");
  await verify(app, boss, amy, "Amy", "woman"); await goLive(boss, amy);
  await verify(app, boss, ben, "Ben", "man"); amyId = await idOf(amy);
});
after(() => app.mf.dispose());
const one = (id) => app.db.prepare("SELECT * FROM bookings WHERE id = ?").bind(id).first();
const paidBooking = async (at) => { const b = ok(await order(ben, amyId, at)); ok(await ben("POST", `/api/bookings/${b.id}/pretend-pay`, {})); return b.id; };

test("under-18s are refused, and nobody unverified can book or message", async () => {
  const kid = await app.login("kid@test.co");
  assert.equal((await kid("POST", "/api/me/details", { name: "Kid", gender: "man", dob: `${new Date().getFullYear() - 17}-01-01` })).status, 403);
  assert.equal((await order(cat, amyId, { day: "2030-01-01", time: "10:00" })).status, 403);
  assert.equal((await cat("POST", "/api/threads", { companion: amyId })).status, 403);
});

test("public pages never show private details", async () => {
  const text = JSON.stringify([ok(await app.as()("GET", "/api/companions?side=woman")), ok(await app.as()("GET", `/api/companions/${amyId}`))]);
  assert.match(text, /"age":\d+/);
  for (const secret of ["amy@test.co", "1995-05-05", "712345678", "photo/", "id/"]) assert.ok(!text.includes(secret), secret);
});

test("ID pictures are only for admins and are deleted after the decision", async () => {
  const dan = await app.login("dan@test.co"), danId = await idOf(dan);
  ok(await dan("POST", "/api/me/details", { name: "Dan", gender: "man", dob: "1990-01-01" }));
  ok(await dan("PUT", "/api/me/id/card", JPEG)); ok(await dan("PUT", "/api/me/id/selfie", JPEG)); ok(await dan("POST", "/api/me/id/send"));
  assert.equal((await ben("GET", `/api/admin/id/${danId}/card`)).status, 403);
  assert.equal((await dan("GET", `/api/admin/id/${danId}/card`)).status, 403);
  assert.equal((await app.as()("GET", `/api/admin/overview`)).status, 401);
  assert.equal((await boss("GET", `/api/admin/id/${danId}/card`)).status, 200);
  ok(await boss("POST", `/api/admin/id/${danId}`, { approve: false, note: "Blurry" }));
  assert.equal((await app.files.list({ prefix: `id/${danId}` })).objects.length, 0);
});

test("only real pictures can be uploaded, and hidden profiles' photos stay hidden", async () => {
  assert.equal((await ben("POST", "/api/profile/photos", new TextEncoder().encode("<svg onload=alert(1)>"))).status, 400);
  ok(await ben("PUT", "/api/profile", PROFILE));
  const photo = ok(await ben("POST", "/api/profile/photos", JPEG)).id;
  assert.equal((await app.as()("GET", `/media/photo/${photo}`)).status, 404);
  assert.equal((await ben("GET", `/media/photo/${photo}`)).status, 200);
});

test("requests from other sites are refused", async () => {
  assert.equal((await ben("POST", "/api/logout", {}, { origin: "https://evil.example" })).status, 403);
});

test("book, pay, accept, meet, wait 48 hours, pay out", async () => {
  const id = await paidBooking();
  let b = await one(id);
  assert.deepEqual([b.status, b.total, b.fee], ["requested", 4000, 600]);
  assert.equal((await ben("POST", `/api/bookings/${id}/accept`, {})).status, 403, "the customer can't accept for her");
  assert.equal((await boss("GET", `/api/bookings/${id}`)).status, 404, "strangers can't see it");
  ok(await amy("POST", `/api/bookings/${id}/accept`, {}));
  assert.equal((await ben("POST", `/api/bookings/${id}/review`, { rating: 5 })).status, 409, "no review before it happens");
  await app.cron(b.ends_at + 1000);
  b = await one(id); assert.deepEqual([b.status, b.payout_status], ["done", "waiting"]);
  await app.cron(b.ends_at + 47 * HOUR); assert.equal((await one(id)).payout_status, "waiting");
  await app.cron(b.ends_at + 48 * HOUR + 1000); assert.equal((await one(id)).payout_status, "ready");
  ok(await ben("POST", `/api/bookings/${id}/review`, { rating: 5, body: "Lovely" }));
  ok(await boss("POST", `/api/admin/payout/${id}`, {})); assert.equal((await one(id)).payout_status, "paid");
});

test("two people can't take the same time", async () => {
  await verify(app, boss, cat, "Cat", "woman");
  const at = await slot(ben, amyId, 2, 4);
  const got = await Promise.all([order(ben, amyId, at), order(cat, amyId, at), order(ben, amyId, at)]);
  assert.deepEqual(got.map((r) => r.status).sort(), [200, 409, 409]);
});

test("declining, silence and late cancelling each do the right thing with the money", async () => {
  const a = await paidBooking(await slot(ben, amyId, 2, 5));
  ok(await amy("POST", `/api/bookings/${a}/decline`, {}));
  assert.deepEqual([(await one(a)).status, (await one(a)).refund_status], ["declined", "done"]);
  const s = await paidBooking(await slot(ben, amyId, 2, 5));
  await app.cron(Date.now() + 25 * HOUR);
  assert.deepEqual([(await one(s)).status, (await one(s)).refund_status], ["expired", "done"]);
  const early = await paidBooking(await slot(ben, amyId, 2, 5)); ok(await amy("POST", `/api/bookings/${early}/accept`, {}));
  ok(await ben("POST", `/api/bookings/${early}/cancel`, {})); assert.equal((await one(early)).refund_status, "done");
  const late = await paidBooking(await slot(ben, amyId, 2, 5)); ok(await amy("POST", `/api/bookings/${late}/accept`, {}));
  await app.db.prepare("UPDATE bookings SET starts_at = ?, ends_at = ? WHERE id = ?").bind(Date.now() + 3 * HOUR, Date.now() + 5 * HOUR, late).run();
  ok(await ben("POST", `/api/bookings/${late}/cancel`, {}));
  assert.deepEqual([(await one(late)).refund_status, (await one(late)).payout_status], ["none", "waiting"]);
});

test("a reported problem stops the payout until an admin decides", async () => {
  const id = await paidBooking(await slot(ben, amyId, 2, 5)); ok(await amy("POST", `/api/bookings/${id}/accept`, {}));
  await app.db.prepare("UPDATE bookings SET starts_at = ?, ends_at = ? WHERE id = ?").bind(Date.now() - 4 * HOUR, Date.now() - 2 * HOUR, id).run();
  await app.cron(Date.now());
  assert.equal((await amy("POST", `/api/bookings/${id}/problem`, { reason: "I felt unsafe", details: "Something long enough" })).status, 409);
  ok(await ben("POST", `/api/bookings/${id}/problem`, { reason: "They didn't show up", details: "Waited for an hour, nobody came." }));
  await app.cron(Date.now() + 100 * HOUR);
  assert.equal((await one(id)).payout_status, "on_hold");
  await boss("POST", `/api/admin/payout/${id}`, {}); assert.equal((await one(id)).payout_status, "on_hold", "an admin can't pay it out by accident");
  const d = ok(await boss("GET", "/api/admin/overview")).disputes[0];
  ok(await boss("POST", `/api/admin/dispute/${d.id}`, { outcome: "refund", note: "No show confirmed" }));
  assert.deepEqual([(await one(id)).payout_status, (await one(id)).refund_status], ["cancelled", "done"]);
});

test("women-only profiles refuse men, and blocking hides both people", async () => {
  ok(await amy("PUT", "/api/profile", { ...PROFILE, accepts: "woman" }));
  assert.equal((await order(ben, amyId)).status, 403);
  ok(await amy("PUT", "/api/profile", PROFILE));
  const t = ok(await ben("POST", "/api/threads", { companion: amyId })).id;
  ok(await ben("POST", `/api/threads/${t}`, { body: "Hello" }));
  assert.equal((await cat("GET", `/api/threads/${t}`)).status, 404, "strangers can't read a chat");
  ok(await amy("POST", "/api/reports", { user: await idOf(ben), reason: "Rude or abusive" }));
  assert.equal((await ben("POST", `/api/threads/${t}`, { body: "Hey" })).status, 403);
  assert.equal(ok(await ben("GET", "/api/companions?side=woman")).people.filter((p) => !p.sample).length, 0);
});

test("changing the wording sends a live profile back for a check; closing an account logs it out", async () => {
  ok(await amy("PUT", "/api/profile", { ...PROFILE, headline: "Something new" }));
  assert.equal(ok(await app.as()("GET", "/api/companions?side=woman")).people.filter((p) => !p.sample).length, 0);
  ok(await boss("POST", `/api/admin/ban/${await idOf(cat)}`, {}));
  assert.equal(ok(await cat("GET", "/api/me")).user, null);
});

test("login codes run out after five wrong tries", async () => {
  const anon = app.as(); const { body } = await anon("POST", "/api/login/code", { email: "x@test.co" });
  const wrong = body.code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) assert.equal((await anon("POST", "/api/login", { email: "x@test.co", code: wrong })).status, 400);
  assert.equal((await anon("POST", "/api/login", { email: "x@test.co", code: body.code })).status, 400);
});

test("with a Paystack key: amounts, signatures, late payments and transfers", async () => {
  const calls = []; let amount = 400000;
  const paystack = await start({ PAYSTACK_SECRET_KEY: "sk_test_abc", PAYSTACK_WEBHOOK_SECRET: "whsec_xyz" }, async (req) => {
    const path = new URL(req.url).pathname; calls.push([path, req.method === "POST" ? await req.json() : null]);
    const data = path.includes("initialize") ? { authorization_url: "https://checkout.paystack.com/x" } : path.includes("verify") ? { status: "success", amount, currency: "KES" } : path.includes("recipient") ? { recipient_code: "RCP_1" } : { status: "pending" };
    return MfResponse.json({ status: true, data });
  });
  try {
    const boss = await paystack.login("boss@test.co"), amy = await paystack.login("amy@test.co"), ben = await paystack.login("ben@test.co");
    await verify(paystack, boss, amy, "Amy", "woman"); await goLive(boss, amy); await verify(paystack, boss, ben, "Ben", "man");
    const amyId = await idOf(amy), row = (id) => paystack.db.prepare("SELECT * FROM bookings WHERE id = ?").bind(id).first();
    const hook = async (event, data, good = true) => {
      const raw = JSON.stringify({ event, data }), t = Math.floor(Date.now() / 1000);
      const sig = createHmac("sha512", good ? "whsec_xyz" : "wrong").update(`${t}.${raw}`).digest("hex");
      return (await paystack.mf.dispatchFetch(`${ORIGIN}/api/paystack/webhook`, { method: "POST", headers: { "paystack-signature": `t=${t},v1=whk_1:${sig}` }, body: raw })).status;
    };
    const b = ok(await order(ben, amyId)); assert.equal(b.payAt, "https://checkout.paystack.com/x");
    assert.equal(calls.find(([p]) => p.includes("initialize"))[1].amount, 400000);
    assert.equal((await ben("POST", `/api/bookings/${b.id}/pretend-pay`, {})).status, 404);
    const ref = (await row(b.id)).pay_ref;
    assert.equal(await hook("charge.success", { reference: ref }, false), 401); assert.equal((await row(b.id)).status, "unpaid");
    amount = 100; await hook("charge.success", { reference: ref }); assert.equal((await row(b.id)).status, "unpaid", "a wrong amount doesn't count");
    amount = 400000; assert.equal(await hook("charge.success", { reference: ref }), 200); await hook("charge.success", { reference: ref });
    assert.equal((await row(b.id)).status, "requested");
    ok(await amy("POST", `/api/bookings/${b.id}/accept`, {}));
    await paystack.cron((await row(b.id)).ends_at + 49 * HOUR); await paystack.cron((await row(b.id)).ends_at + 49 * HOUR);
    ok(await boss("POST", `/api/admin/payout/${b.id}`, {}));
    const sent = calls.filter(([p]) => p === "/transfer"); assert.equal(sent.length, 1); assert.equal(sent[0][1].amount, 340000, "85% goes out");
    await boss("POST", `/api/admin/payout/${b.id}`, {}); assert.equal(calls.filter(([p]) => p === "/transfer").length, 1, "never sent twice");
    await hook("transfer.success", { reference: (await row(b.id)).payout_ref }); assert.equal((await row(b.id)).payout_status, "paid");
    // Paid after the slot had already been given up: goes straight back.
    const late = ok(await order(ben, amyId, await slot(ben, amyId, 2, 4))); await paystack.db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").bind(late.id).run();
    await hook("charge.success", { reference: (await row(late.id)).pay_ref }); assert.equal((await row(late.id)).refund_status, "sent");
    assert.equal(calls.filter(([p]) => p === "/refund").length, 1);
  } finally { await paystack.mf.dispose(); }
});

test("live Paystack keys are refused in a test build", async () => {
  const live = await start({ PAYSTACK_SECRET_KEY: "sk_live_abc" });
  try {
    const boss = await live.login("boss@test.co"), amy = await live.login("amy@test.co"), ben = await live.login("ben@test.co");
    await verify(live, boss, amy, "Amy", "woman"); await goLive(boss, amy); await verify(live, boss, ben, "Ben", "man");
    assert.equal((await order(ben, await idOf(amy))).status, 503);
  } finally { await live.mf.dispose(); }
});

test("sample people fill a test site, say yes by themselves, and never show on a live one", async () => {
  const site = await start();
  try {
    await site.cron(Date.now()); await site.cron(Date.now());
    const people = ok(await site.as()("GET", "/api/companions?side=woman")).people;
    assert.equal(people.length, 24); assert.ok(people.every((p) => p.sample && p.photos.length === 1));
    // The preview opens from the list alone, so it has to agree with the full profile.
    for (const p of people.slice(0, 3)) {
      const full = ok(await site.as()("GET", `/api/companions/${p.id}`)).person;
      assert.ok(p.about && full.about.startsWith(p.about)); assert.ok(p.next.day && /^\d\d:\d\d$/.test(p.next.time));
    }
    const boss = await site.login("boss@test.co"), ben = await site.login("ben@test.co"); await verify(site, boss, ben, "Ben", "man");
    const who = people.find((p) => p.kind === "city" && p.done > 15).id, b = ok(await order(ben, who));
    ok(await ben("POST", `/api/bookings/${b.id}/pretend-pay`, {}));
    assert.equal(ok(await ben("GET", `/api/bookings/${b.id}`)).booking.status, "accepted");
  } finally { await site.mf.dispose(); }
  const live = await start({ APP_ENV: "live" });
  try {
    await live.db.prepare("INSERT INTO users (id, email, name, gender, dob, id_status, sample, created_at) VALUES ('s','s@s','S','woman','1990-01-01','approved',1,0)").run();
    await live.db.prepare("INSERT INTO profiles (user_id, status, live_at, created_at) VALUES ('s','live',0,0)").run();
    await live.cron(Date.now());
    assert.equal(ok(await live.as()("GET", "/api/companions?side=woman")).people.filter((p) => !p.sample).length, 0);
    assert.equal((await live.as()("GET", "/api/companions/s")).status, 404);
  } finally { await live.mf.dispose(); }
});
