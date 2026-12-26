// Made-up people so a test site isn't empty. The photos are free stock pictures (see "credit"
// in samples.json) of people who have nothing to do with Tagalong, so every page labels them
// "Sample", and nothing here is ever shown once APP_ENV is "live".
import people from "./samples.json";
import { feeOf } from "../shared";

const DAY = 86400_000;
const GUESTS = ["Kevin", "Mercy", "Tobi", "Aisha", "Lindiwe"];
const WORDS = ["Easy to talk to and right on time.", "Felt relaxed from the very first message.", "Exactly what the profile says. Already booked again.", "The hours flew by.", "Kind, funny and well prepared."];
const ABOUT: Record<string, string> = {
  city: "I've lived here for years and still find new corners every month. I skip the tourist list and take you where I'd take a friend. Tell me what you like and I'll plan around it.",
  meals: "Eating alone is fine. Eating with someone who orders too many starters is better. I'm easy company, I ask good questions, and I know what's worth ordering.",
  movies: "I'll watch nearly anything and I never talk during the film. After, I'll happily argue about the ending over something to eat.",
  events: "Weddings, launches, work dinners. I'm comfortable in a room full of strangers and I'll make sure you are too. Send me the dress code and who I should know about.",
  outdoors: "I'm outside most weekends. I pick routes to match your pace, bring snacks, and don't mind long quiet stretches. Good shoes are all you need.",
  gym: "Starting is the hard part, so don't do it by yourself. I'll go with you, show you how things work and keep you company. I'm a gym buddy, not a personal trainer.",
  lang: "We just talk. I'll slow down when you need it and send you notes on what to work on next. Mistakes are the whole point, so make plenty.",
  games: "Co-op, competitive or something silly. I'm patient with beginners and I won't shout at you. Tell me what you play and I'll be ready.",
  chat: "Some days you just need another voice. Tell me about your day, practise a hard conversation, or work quietly with me on the line. I only give advice if you ask.",
  shop: "I'll tell you the truth in the fitting room, kindly. I'm good with budgets, better with thrift shops, and I can spot a bad zip from across the room.",
};

export async function addSamples(env: Env, now = Date.now()) {
  if (env.APP_ENV === "live" || (await env.DB.prepare("SELECT 1 FROM users WHERE sample = 1 LIMIT 1").first())) return;
  const year = new Date(now).getUTCFullYear();
  const users = [
    ...GUESTS.map((name, i) => ({ id: `sample-guest${i}`, name, gender: i % 2 ? "woman" : "man", dob: `${year - 31}-01-01` })),
    ...people.map((p) => ({ id: p.id, name: p.name, gender: p.side, dob: `${year - p.age}-01-01` })),
  ];
  const profiles = people.map((p, n) => ({ ...p, about: ABOUT[p.kind], days: p.done > 15 ? "0,1,2,3,4,5,6" : "2,4,5,6", liveAt: now - (p.rating ? 80 : 5) * DAY - n * 1000 }));
  const bookings = people.flatMap((p, n) => Array.from({ length: p.done }, (_, i) => ({ id: `${p.id}-${i}`, guest: `sample-guest${(n + i) % 5}`, companion: p.id, at: now - (4 + i) * DAY, price: p.price, fee: feeOf(p.price) })));
  const reviews = people.flatMap((p, n) => Array.from({ length: Math.min(p.done, 6) }, (_, i) => ({ id: `${p.id}-${i}`, guest: `sample-guest${(n + i) % 5}`, companion: p.id, rating: i === 5 && p.rating < 5 ? 4 : 5, body: WORDS[(n + i) % 5], at: now - (3 + i) * DAY })));
  const add = (sql: string, rows: unknown[]) => env.DB.prepare(`${sql} FROM json_each(?1)`).bind(JSON.stringify(rows));
  const v = (...keys: string[]) => keys.map((k) => `value ->> '${k}'`).join(", ");
  // One statement per table, so this also fits inside the free plan's limits.
  await env.DB.batch([
    add(`INSERT INTO users (id, name, gender, dob, email, id_status, sample, created_at) SELECT ${v("id", "name", "gender", "dob")}, value ->> 'id' || '@sample.invalid', 'approved', 1, ${now}`, users),
    add(`INSERT INTO profiles (user_id, city, kind, headline, about, languages, price, mode, days, live_at, status, created_at) SELECT ${v("id", "city", "kind", "headline", "about", "languages", "price", "mode", "days", "liveAt")}, 'live', ${now}`, profiles),
    add(`INSERT INTO photos (id, user_id, key, position) SELECT ${v("id", "id")}, 'asset:' || (value ->> 'photo'), 1`, people),
    add(`INSERT INTO bookings (id, customer_id, companion_id, title, mode, starts_at, ends_at, hours, price, total, fee, status, pay_ref, paid_at, payout_status, created_at) SELECT ${v("id", "guest", "companion")}, 'Sample booking', 'person', value ->> 'at', (value ->> 'at') + 3600000, 1, ${v("price", "price", "fee")}, 'done', ${v("id", "at")}, 'paid', value ->> 'at'`, bookings),
    add(`INSERT INTO reviews (booking_id, companion_id, customer_id, rating, body, created_at) SELECT ${v("id", "companion", "guest", "rating", "body", "at")}`, reviews),
  ]);
}
