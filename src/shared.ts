// Rules and lists used by both the server and the pages.
export const KINDS = {
  city: "City guide", meals: "Meals", movies: "Movies", events: "Events", outdoors: "Outdoors",
  gym: "Gym", lang: "Languages", games: "Gaming", chat: "Chat or call", shop: "Shopping",
} as const;
export type Kind = keyof typeof KINDS;

// What can be booked for each activity: [title, hours, one-line description]
export const OFFERS: Record<Kind, [string, number, string][]> = {
  city: [["Quick look around", 2, "One neighborhood, on foot, with a coffee stop"], ["Half a day in town", 4, "Market, lunch and two places off the map"], ["New in town starter day", 6, "Transport, shops and where to eat"]],
  meals: [["Lunch", 1, "Somewhere quick near you"], ["Dinner", 2, "Good food and good questions"], ["Food crawl", 3, "Three stops, one dish at each"]],
  movies: [["One film", 3, "Meet at the cinema"], ["Film and food", 4, "Dinner and a proper debate after"], ["Double bill", 6, "For the committed"]],
  events: [["Work event", 2, "Someone to keep you moving"], ["Dinner guest", 3, "For the table you do not want to face alone"], ["Wedding or party", 5, "From the ceremony to the dance floor"]],
  outdoors: [["Easy walk", 2, "Flat, scenic and good for talking"], ["Morning hike", 4, "Moderate trail, home by lunch"], ["Full day out", 7, "Longer route with a picnic stop"]],
  gym: [["First visit", 1, "A calm tour of the floor"], ["Workout together", 2, "The same session, side by side"], ["Long session", 3, "Warm-up to cool-down, no rush"]],
  lang: [["Conversation hour", 1, "Any level, any topic"], ["Talk and notes", 2, "With corrections you can keep"], ["Deep practice", 3, "For exams, interviews and moves abroad"]],
  games: [["One hour", 1, "A few quick rounds"], ["Learn a new game", 2, "Patient teaching included"], ["Evening session", 3, "Settle in and finish a level"]],
  chat: [["A good chat", 1, "Voice or video, whichever suits"], ["Practise something", 1, "Interviews, speeches, difficult talks"], ["Work side by side", 3, "Keep each other on track"]],
  shop: [["Find one thing", 2, "A suit, a dress, a gift"], ["Thrift hunt", 3, "Second-hand, first-rate"], ["Wardrobe refresh", 4, "Set a budget and stick to it"]],
};

export const FEE_PERCENT = 15;
export const PRICE_MIN = 500;
export const PRICE_MAX = 5000;
export const HOURS_MAX = 8;
export const BOOK_DAYS_AHEAD = 7;
export const PAYOUT_DELAY_HOURS = 48;
export const FREE_CANCEL_HOURS = 24;
export const DISPUTE_REASONS = ["They didn't show up", "It wasn't what was offered", "I felt unsafe", "They asked for something against the rules", "Something else"];
export const REPORT_REASONS = ["Asked for sexual services", "Made me feel unsafe", "Wanted payment elsewhere", "Not who they said", "Rude or abusive", "Something else"];
export const START_TIMES = ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00"];

const HOUR = 3600_000;
const EAT = 3 * HOUR; // Kenya is UTC+3 all year

/** "2027-01-02" and "14:00" in Kenyan time, as a timestamp. */
export const eatTime = (day: string, time: string) => Date.parse(`${day}T${time}:00Z`) - EAT;
/** The Kenyan calendar day of a timestamp, as "2027-01-02". */
export const eatDay = (at: number) => new Date(at + EAT).toISOString().slice(0, 10);
export const eatWeekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
export const eatHour = (at: number) => new Date(at + EAT).getUTCHours();

export const feeOf = (total: number) => Math.round((total * FEE_PERCENT) / 100);
export const kes = (n: number) => `KES ${n.toLocaleString("en-US")}`;

export function ageFrom(dob: string, now = Date.now()) {
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = eatDay(now).split("-").map(Number);
  return ty! - y! - (tm! < m! || (tm === m && td! < d!) ? 1 : 0);
}
