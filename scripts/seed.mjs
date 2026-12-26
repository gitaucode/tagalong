// Fills your LOCAL database with sample people so there's something to look at.
// The photos are stock pictures from Unsplash and every detail is made up:
// never run anything like this against the real site.
import { readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";

const { env, dispose } = await getPlatformProxy();
if (env.APP_ENV !== "local") throw new Error("Only for local use. Copy .dev.vars.example to .dev.vars first.");
const db = env.DB, DAY = 86400_000, now = Date.now();
const people = JSON.parse(readFileSync("seed/people.json", "utf8"));
const slug = (s) => s.normalize("NFD").replace(/[^a-zA-Z]/g, "").toLowerCase();
const about = "I've been doing this for a while and I enjoy it. I'm easy to talk to, always on time, and happy to plan around what you like. Send me a message first if you want to check anything.";
const words = ["Easy to talk to and right on time.", "Felt relaxed from the very first message.", "Exactly what the profile says. Already booked again.", "The hours flew by.", "Kind, funny and well prepared."];

await db.batch(["admin_log", "saved", "blocks", "reports", "disputes", "reviews", "messages", "threads", "bookings", "photos", "profiles", "sessions", "users"].map((t) => db.prepare(`DELETE FROM ${t}`)));
const user = (id, name, gender, age, email) => db.prepare("INSERT INTO users (id, email, name, gender, dob, id_status, created_at) VALUES (?,?,?,?,?,'approved',?)").bind(id, email, name, gender, `${new Date().getFullYear() - age - 1}-03-10`, now - 90 * DAY);
const guests = ["Daniel", "Wanjiru", "Priya", "Tom", "Achieng"];
await db.batch([user("customer", "Sam", "man", 31, "customer@example.com"), user("admin", "Admin", "woman", 40, "admin@example.com"), ...guests.map((g, i) => user(`guest${i}`, g, i % 2 ? "woman" : "man", 30 + i, `guest${i}@example.com`))]);

for (const [n, p] of people.entries()) {
  const key = slug(p.name), id = `${p.side}-${key}`, fresh = !p.rating;
  await env.FILES.put(`photo/${id}/1`, readFileSync(`seed/photos/${key}.jpg`), { httpMetadata: { contentType: "image/jpeg" } });
  const days = p.today ? "0,1,2,3,4,5,6" : "2,4,6";
  await db.batch([
    user(id, p.name, p.side, p.age, `${id}@example.com`),
    db.prepare("INSERT INTO profiles (user_id, city, kind, headline, about, languages, price, mode, accepts, days, payout_phone, status, live_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'live',?,?)")
      .bind(id, "Nairobi", p.kind, p.headline, about, p.kind === "lang" ? "English and more" : "English and Swahili", p.price, p.mode, p.name === "Joy" ? "woman" : "anyone", days, "0700000000", now - (fresh ? 5 : 80) * DAY - n * 1000, now - 80 * DAY),
    db.prepare("INSERT INTO photos (id, user_id, key, position) VALUES (?,?,?,1)").bind(`${id}-1`, id, `photo/${id}/1`),
  ]);
  const past = Array.from({ length: Math.ceil(p.done / 2) }, (_, i) => ({ id: `${id}-b${i}`, at: now - (4 + i) * DAY, guest: `guest${(n + i) % 5}` }));
  if (past.length) await db.batch(past.flatMap((b, i) => [
    db.prepare("INSERT INTO bookings (id, customer_id, companion_id, title, mode, starts_at, ends_at, hours, price, total, fee, status, pay_ref, paid_at, payout_status, created_at) VALUES (?,?,?,'Sample booking','person',?,?,1,?,?,?,'done',?,?,'paid',?)").bind(b.id, b.guest, id, b.at, b.at + 3600_000, p.price, p.price, p.price * 0.15, b.id, b.at, b.at),
    ...(i < 6 ? [db.prepare("INSERT INTO reviews (booking_id, companion_id, customer_id, rating, body, created_at) VALUES (?,?,?,?,?,?)").bind(b.id, id, b.guest, i === 5 && p.rating < 5 ? 4 : 5, words[(n + i) % 5], b.at + DAY)] : []),
  ]));
}
console.log(`Added ${people.length} sample people. Log in as customer@example.com, admin@example.com or woman-imani@example.com.`);
await dispose();
