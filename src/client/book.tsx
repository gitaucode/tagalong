import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { DISPUTE_REASONS, FREE_CANCEL_HOURS, HOURS_MAX, KINDS, OFFERS, PAYOUT_DELAY_HOURS, eatTime, kes } from "../shared";
import { type Booking, type Person, Chips, Face, Icon, MODE, Oops, PlayIcon, Star, Wait, api, behind, hoursText, photo, useAct, useLoad, useMe, useTitle, useVoice, when } from "./lib";

const dayName = (day: string, i: number) => (i === 0 ? "Today" : new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }));

export function Profile() {
  const { id = "" } = useParams();
  const { data, error } = useLoad<{ person: Person; reviews: { rating: number; body: string; at: number; name: string }[] }>(`/companions/${id}`);
  const { me } = useMe();
  const go = useNavigate();
  const act = useAct();
  const p = data?.person;
  useTitle(p?.name ?? "Profile");
  const [offer, setOffer] = useState(0), [hours, setHours] = useState<number | null>(null), [mode, setMode] = useState<"person" | "online" | null>(null);
  const [day, setDay] = useState<string | null>(null), [time, setTime] = useState<string | null>(null);
  const offers = p ? OFFERS[p.kind] : [];
  const h = hours ?? offers[offer]?.[1] ?? 1;
  const { data: free, error: freeError } = useLoad<{ days: { day: string; times: string[] }[] }>(p ? `/companions/${id}/times?hours=${h}` : null);
  const voice = useVoice(`/media/voice/${id}`);
  if (!p) return <Wait error={error} />;
  const how = mode ?? (p.mode === "online" ? "online" : "person");
  const chosen = free?.days.find((d) => d.day === day && d.times.length) ?? free?.days.find((d) => d.times.length);
  const at = chosen?.times.includes(time ?? "") ? time! : chosen?.times[0];
  const next = (path: string) => (!me ? `/login?next=${encodeURIComponent(path)}` : me.idStatus !== "approved" ? `/account?next=${encodeURIComponent(path)}` : path);
  const book = () => go(next(`/book/${id}?${new URLSearchParams({ offer: offers[offer]![0], hours: String(h), mode: how, day: chosen!.day, time: at! })}`));
  const chat = () => {
    if (!me || me.idStatus !== "approved") return go(next(`/p/${id}`));
    void act.run(async () => go(`/messages/${(await api<{ id: string }>("POST", "/threads", { companion: id })).id}`));
  };
  return (
    <main className="wrap page" style={{ maxWidth: 1200, paddingTop: 14 }}>
      <Link className="back" to={p.gender === "woman" ? "/" : "/men"}><Icon name="back" size={18} />Back to browsing</Link>
      <div className="split" style={{ marginTop: 10 }}>
        <div className="stack big">
          {p.sample && <p className="box y"><b>Sample profile.</b> This shows how Tagalong will look. The photo is a stock picture, the details and reviews are made up, and this person isn't on Tagalong.</p>}
          <div>
            <div className={`gallery${p.photos.length < 2 ? " one" : ""}`}><img src={photo(p.photos[0]!)} style={behind(p.photos[0]!)} alt={p.name} />{p.photos.length > 1 && <div>{p.photos.slice(1, 4).map((x) => <img key={x} src={photo(x)} alt="" />)}</div>}</div>
            <div className="row between" style={{ marginTop: 22, gap: "14px 24px" }}>
              <div><h1>{p.name}<span style={{ fontWeight: 400 }} className="muted">, {p.age}</span></h1>
                <div className="row" style={{ gap: "6px 14px", marginTop: 8, fontSize: 15 }}>{p.rating && <Star n={`${p.rating.toFixed(1)} (${p.reviews})`} />}<span>{p.done ? `${p.done} booked` : "New"}</span>{!p.sample && <span className="row" style={{ gap: 5 }}><Icon name="shield" size={18} />ID checked</span>}</div></div>
              {p.voice && <button type="button" className="btn" style={{ background: "var(--pale)", color: "var(--ink)", paddingLeft: 8 }} onClick={voice.toggle}><PlayIcon on={voice.on} size={34} />{voice.on ? "Stop" : `Hear ${p.name}`}</button>}
            </div>
          </div>
          <section><h2>About {p.name}</h2><p style={{ marginTop: 10, fontSize: 17, lineHeight: 1.6, maxWidth: "38em", whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{p.about}</p>
            <div className="row" style={{ gap: 8, marginTop: 16 }}><span className="tag y">{KINDS[p.kind]}</span><span className="tag">{p.city}</span><span className="tag">{MODE[p.mode]}</span><span className="tag">Speaks {p.languages}</span>{p.accepts !== "anyone" && <span className="tag">{p.accepts === "woman" ? "Women" : "Men"} only</span>}</div></section>
          <section><h2>What you can book</h2><div className="stack tight" style={{ marginTop: 14 }}>{offers.map(([t, n, sub], i) => (
            <button key={t} type="button" className="choice" aria-pressed={i === offer} onClick={() => { setOffer(i); setHours(null); }}><span><b>{t}</b><small>{sub}</small></span><span><b>{kes(p.price * n)}</b><small>{hoursText(n)}</small></span></button>))}</div></section>
          <section><h2>{data.reviews.length ? (p.sample ? "Sample reviews" : "What people say") : "No reviews yet"}</h2>
            <ul className="reviews" style={{ marginTop: 14 }}>{data.reviews.map((r, i) => <li key={i}><Star n={r.rating} />{r.body && <p style={{ margin: "6px 0 10px", overflowWrap: "anywhere" }}>{r.body}</p>}<p className="small muted">{r.name}, {new Date(r.at).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</p></li>)}</ul></section>
        </div>
        <aside id="book" className="box stack" aria-label="Book" style={{ boxShadow: "0 8px 28px rgba(23,23,26,.07)" }}>
          <div><span style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-.03em" }}>{kes(p.price)}</span><span className="muted"> an hour</span></div>
          {p.mode === "both" && <div className="seg" role="group" aria-label="How you meet">{(["person", "online"] as const).map((m) => <button key={m} type="button" aria-pressed={how === m} onClick={() => setMode(m)}>{MODE[m]}</button>)}</div>}
          <Oops>{freeError}</Oops>
          <div><h3 style={{ marginBottom: 10 }}>Pick a day</h3><div className="days">{(free?.days ?? []).map((d, i) => <button key={d.day} type="button" className="slot" disabled={!d.times.length} aria-pressed={d.day === chosen?.day} onClick={() => setDay(d.day)}><small>{dayName(d.day, i)}</small>{Number(d.day.slice(8))}</button>)}</div></div>
          {chosen ? <div><h3 style={{ marginBottom: 10 }}>Start time</h3><div className="times">{chosen.times.map((t) => <button key={t} type="button" className="slot" aria-pressed={t === at} onClick={() => setTime(t)}>{t}</button>)}</div></div> : free && <p>No free times in the next week for {hoursText(h)}. Try fewer hours, or send a message.</p>}
          <div className="row between"><h3>Hours</h3><div className="row" style={{ gap: 6 }}><button type="button" className="round" aria-label="One hour less" disabled={h <= 1} onClick={() => setHours(h - 1)}>&minus;</button><b aria-live="polite" style={{ minWidth: 34, textAlign: "center" }}>{h}</b><button type="button" className="round" aria-label="One hour more" disabled={h >= HOURS_MAX} onClick={() => setHours(h + 1)}>+</button></div></div>
          <div className="total"><span>Total</span><span aria-live="polite">{kes(p.price * h)}</span></div>
          <button type="button" className="btn yellow wide" disabled={!chosen || me?.id === p.id} onClick={book}>Book {p.name}</button>
          <button type="button" className="btn line wide" disabled={act.busy || me?.id === p.id} onClick={chat}>Message first</button>
          <Oops>{act.error}</Oops>
          <p className="small muted">If {p.name} can't accept, you get a full refund. If something goes wrong, tell us within {PAYOUT_DELAY_HOURS} hours of the booking.</p>
        </aside>
      </div>
      <div className="bookbar"><div><b className="price">{kes(p.price)}</b><span className="muted">/hr</span></div><button type="button" className="btn yellow" onClick={() => document.getElementById("book")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}>See times</button></div>
    </main>
  );
}

export function Confirm() {
  const { id = "" } = useParams();
  const [q] = useSearchParams();
  const { data, error } = useLoad<{ person: Person }>(`/companions/${id}`);
  const [place, setPlace] = useState(""), [extra, setExtra] = useState("");
  const act = useAct(), go = useNavigate();
  useTitle("Confirm and pay");
  const p = data?.person;
  if (!p) return <Wait error={error} />;
  const hours = Number(q.get("hours")) || 1, online = q.get("mode") === "online", day = q.get("day") ?? "", time = q.get("time") ?? "";
  const pay = () => act.run(async () => {
    const r = await api<{ id: string; payAt: string }>("POST", "/bookings", { companion: id, offer: q.get("offer"), mode: online ? "online" : "person", hours, day, time, place, note: extra });
    if (r.payAt.startsWith("/")) go(r.payAt); else location.assign(r.payAt);
  });
  return (
    <main className="wrap mid page" style={{ paddingTop: 14 }}>
      <Link className="back" to={`/p/${id}`}><Icon name="back" size={18} />Back to {p.name}'s profile</Link>
      <h1 style={{ margin: "8px 0 26px" }}>Confirm and pay</h1>
      <form className="split" onSubmit={(e) => { e.preventDefault(); void pay(); }}>
        <div className="stack">
          <h2>The plan</h2>
          {online ? <p>{p.name} will add a call link to your booking page before you start. Your phone number stays private.</p> : <label className="field"><span>Where will you meet?</span><input required minLength={3} maxLength={200} value={place} onChange={(e) => setPlace(e.target.value)} placeholder="A cafe, a mall entrance, a hotel lobby" /><small>Public places only. No homes or hotel rooms.</small></label>}
          <label className="field"><span>Anything {p.name} should know? <span className="muted" style={{ fontWeight: 400 }}>Optional</span></span><textarea maxLength={500} value={extra} onChange={(e) => setExtra(e.target.value)} /></label>
        </div>
        <aside className="box stack" aria-label="Your booking">
          <div className="row" style={{ gap: 14, flexWrap: "nowrap" }}><Face name={p.name} id={p.photos[0] ?? null} large /><div><b style={{ fontSize: 19 }}>{p.name}, {p.age}</b><p className="muted">{q.get("offer")}</p></div></div>
          <dl className="sum"><dt>When</dt><dd>{day && time ? when(eatTime(day, time)) : ""}</dd><dt>How</dt><dd>{online ? "Online" : "In person"}</dd><dt>{kes(p.price)} x {hoursText(hours)}</dt><dd>{kes(p.price * hours)}</dd><dt>Booking fee</dt><dd>None</dd></dl>
          <div className="total"><span>Total</span><span>{kes(p.price * hours)}</span></div>
          <Oops>{act.error}</Oops>
          <button className="btn yellow wide" disabled={act.busy}>{act.busy ? "One moment..." : `Pay ${kes(p.price * hours)}`}</button>
          <p className="small muted">You'll pay by M-Pesa or card on Paystack's secure page. Cancel up to {FREE_CANCEL_HOURS} hours before for a full refund.</p>
        </aside>
      </form>
    </main>
  );
}

const STATUS: Record<Booking["status"], [string, string]> = { unpaid: ["Not paid yet", "r"], requested: ["Waiting for an answer", "y"], accepted: ["Accepted", "g"], done: ["Finished", ""], expired: ["Ended", ""], declined: ["Declined", ""], cancelled: ["Cancelled", ""] };
export const StatusTag = ({ s }: { s: Booking["status"] }) => <span className={`tag ${STATUS[s][1]}`}>{STATUS[s][0]}</span>;

export function Bookings() {
  useTitle("Bookings");
  const { data, error } = useLoad<{ bookings: Booking[] }>("/bookings");
  if (!data) return <Wait error={error} />;
  const live = data.bookings.filter((b) => ["unpaid", "requested", "accepted"].includes(b.status)).sort((a, b) => a.startsAt - b.startsAt), past = data.bookings.filter((b) => !live.includes(b));
  const list = (title: string, items: Booking[]) => items.length > 0 && <section className="stack tight" style={{ marginTop: 26 }}><h2>{title}</h2>{items.map((b) => (
    <Link key={b.id} className="item" to={`/bookings/${b.id}`}><Face name={b.other.name} id={b.other.photo} /><div><b>{b.title} with {b.other.name}</b><p className="muted small">{when(b.startsAt)}, {hoursText(b.hours)}{b.role === "companion" ? ", you're hosting" : ""}</p></div><StatusTag s={b.status} /></Link>))}</section>;
  return <main className="wrap mid page"><h1>Bookings</h1>{list("Coming up", live)}{list("Earlier", past)}{!data.bookings.length && <div className="box center stack" style={{ marginTop: 26, alignItems: "center", padding: "48px 24px" }}><h2>No bookings yet</h2><p className="muted">When you book someone, it shows up here.</p><Link className="btn" to="/">Find someone</Link></div>}</main>;
}

const REFUND: Record<Booking["refund"], string> = { none: "", needed: "Your refund is on its way.", sent: "Your refund is being processed. It can take a few days to arrive.", done: "You've been refunded in full.", failed: "Your refund is delayed. Our team has been told and will sort it out." };
const PAYOUT: Record<string, string> = { waiting: "Waiting for the 48 hours to pass", on_hold: "Paused while we look into a problem", ready: "Ready to be sent", sending: "On its way to your M-Pesa", paid: "Sent to your M-Pesa", failed: "Delayed. Our team is sorting it out", cancelled: "Not paid, because the customer was refunded" };

export function BookingPage() {
  const { id = "" } = useParams();
  const { data, error, reload } = useLoad<{ booking: Booking; pretend: boolean }>(`/bookings/${id}`);
  const act = useAct(), go = useNavigate();
  const [link, setLink] = useState(""), [sure, setSure] = useState(false);
  const b = data?.booking;
  useTitle(b ? b.title : "Booking");
  // Just back from paying: look again a few times, in case the confirmation is a little slow.
  const unpaid = b?.status === "unpaid" && !data?.pretend;
  useEffect(() => { if (!unpaid) return; const t = setInterval(() => void reload(), 4000), stop = setTimeout(() => clearInterval(t), 40000); return () => { clearInterval(t); clearTimeout(stop); }; }, [unpaid, reload]);
  if (!b) return <Wait error={error} />;
  const now = Date.now(), customer = b.role === "customer";
  const post = (path: string, body: unknown = {}, method = "POST") => act.run(async () => { await api(method, `/bookings/${id}/${path}`, body); setSure(false); await reload(); });
  const pay = () => act.run(async () => { const r = await api<{ payAt: string | null }>("POST", `/bookings/${id}/pay`, {}); if (r.payAt && !r.payAt.startsWith("/")) location.assign(r.payAt); else await reload(); });
  const chat = () => act.run(async () => {
    const t = (await api<{ threads: { id: string; other_id: string; customer: number }[] }>("GET", "/threads")).threads.find((x) => x.other_id === b.other.id && !!x.customer === customer);
    go(t ? `/messages/${t.id}` : "/messages");
  });
  const early = b.startsAt - now >= FREE_CANCEL_HOURS * 3600_000, canCancel = b.startsAt > now && (customer ? ["unpaid", "requested", "accepted"] : ["accepted"]).includes(b.status);
  const canReport = customer && !b.dispute && ["accepted", "done"].includes(b.status) && now >= b.startsAt && now <= b.endsAt + PAYOUT_DELAY_HOURS * 3600_000;
  return (
    <main className="wrap mid page" style={{ paddingTop: 14 }}>
      <Link className="back" to="/bookings"><Icon name="back" size={18} />All bookings</Link>
      <div className="split" style={{ marginTop: 8 }}>
        <div className="stack">
          <div className="row" style={{ gap: 14 }}><Face name={b.other.name} id={b.other.photo} large /><div><h1>{b.title}</h1><p className="muted">with {b.other.name}</p></div></div>
          <div><StatusTag s={b.status} /></div>
          <Oops>{act.error}</Oops>
          {b.status === "unpaid" && customer && <div className="box y stack"><h2>One step left</h2>{data!.pretend
            ? <><p>This is a test site, so no real money moves. In the finished app you'd pay by M-Pesa or card here.</p><button className="btn wide" disabled={act.busy} onClick={() => void post("pretend-pay")}>Pretend to pay {kes(b.total)}</button></>
            : <><p>We're keeping this time for you for 20 minutes. If you've just paid, this page updates by itself.</p><button className="btn wide" disabled={act.busy} onClick={() => void pay()}>Pay {kes(b.total)}</button></>}</div>}
          {b.status === "requested" && (customer ? <div className="box y"><h2>Request sent to {b.other.name}</h2><p style={{ marginTop: 6 }}>You'll hear back within 24 hours. No answer means a full refund.</p></div>
            : <div className="box y stack"><h2>Can you make it?</h2><p>Answer within 24 hours, or the request ends and {b.other.name} is refunded.</p><div className="row"><button className="btn" disabled={act.busy} onClick={() => void post("accept")}>Accept</button><button className="btn line" disabled={act.busy} onClick={() => void post("decline")}>Decline</button></div></div>)}
          {b.refund !== "none" && customer && <p className={`alert${b.refund === "failed" ? "" : " good"}`} role="status">{REFUND[b.refund]}</p>}
          {b.mode === "online" && b.status === "accepted" && (customer ? (b.callLink ? <a className="btn yellow" href={b.callLink} target="_blank" rel="noreferrer noopener">Join the call</a> : <p className="box">{b.other.name} will add the call link here before you start.</p>)
            : <form className="box stack" onSubmit={(e) => { e.preventDefault(); void post("link", { link }, "PUT"); }}><label className="field"><span>Your call link</span><input type="url" required value={link || b.callLink} onChange={(e) => setLink(e.target.value)} placeholder="https://meet.google.com/..." /><small>Google Meet, Zoom or WhatsApp call links all work.</small></label><button className="btn" disabled={act.busy}>Save link</button></form>)}
          {b.dispute && <div className="box"><h2>Problem reported</h2><p style={{ marginTop: 6 }}>{b.dispute.reason}</p><p className="muted" style={{ marginTop: 6 }}>{b.dispute.outcome ? `Decided: ${b.dispute.outcome === "refund" ? "full refund" : "the payout goes ahead"}. ${b.dispute.note}` : "Our team is looking into it. The payout is paused until we decide."}</p></div>}
          {customer && b.status === "done" && !b.reviewed && <Review id={id} name={b.other.name} onDone={reload} />}
          {canReport && <Problem id={id} onDone={reload} />}
        </div>
        <aside className="box stack">
          <dl className="sum"><dt>When</dt><dd>{when(b.startsAt, true)}</dd><dt>How long</dt><dd>{hoursText(b.hours)}</dd><dt>How</dt><dd>{b.mode === "online" ? "Online" : "In person"}</dd>{b.place && <><dt>Where</dt><dd>{b.place}</dd></>}{b.note && <><dt>Note</dt><dd>{b.note}</dd></>}
            {!customer && <><dt>Customer pays</dt><dd>{kes(b.total)}</dd><dt>Tagalong's 15%</dt><dd>{kes(b.fee ?? 0)}</dd></>}</dl>
          <div className="total"><span>{customer ? "Total" : "You get"}</span><span>{kes(b.total - (b.fee ?? 0))}</span></div>
          {!customer && b.payout && PAYOUT[b.payout] && <p className="small"><b>Payout:</b> {PAYOUT[b.payout]}{b.payout === "waiting" && b.payoutDueAt ? `, on ${when(b.payoutDueAt)}` : ""}.</p>}
          {b.status !== "unpaid" && <button className="btn line wide" disabled={act.busy} onClick={() => void chat()}>Open the chat</button>}
          {canCancel && (sure ? <div className="stack tight"><p className="strong">{b.status === "unpaid" ? "Give up this time?" : customer && b.status === "accepted" && !early ? `It starts in less than ${FREE_CANCEL_HOURS} hours, so you won't get a refund. Cancel anyway?` : customer ? "Cancel and get a full refund?" : `Cancel and refund ${b.other.name}?`}</p><div className="row"><button className="btn danger sm" disabled={act.busy} onClick={() => void post("cancel")}>Yes, cancel</button><button className="btn line sm" onClick={() => setSure(false)}>Keep it</button></div></div>
            : <button className="btn danger wide" onClick={() => setSure(true)}>Cancel booking</button>)}
        </aside>
      </div>
    </main>
  );
}
function Review({ id, name, onDone }: { id: string; name: string; onDone: () => Promise<void> }) {
  const [rating, setRating] = useState(5), [text, setText] = useState(""); const act = useAct();
  return <form className="box stack" onSubmit={(e) => { e.preventDefault(); void act.run(async () => { await api("POST", `/bookings/${id}/review`, { rating, body: text }); await onDone(); }); }}><h2>How was it with {name}?</h2><Chips label="Stars" options={[1, 2, 3, 4, 5].map((n) => [n, String(n)] as const)} value={rating} onPick={setRating} /><label className="field"><span>A few words</span><textarea maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /><small>Your first name is shown with it.</small></label><Oops>{act.error}</Oops><button className="btn" disabled={act.busy}>Post review</button></form>;
}
function Problem({ id, onDone }: { id: string; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false), [reason, setReason] = useState(""), [text, setText] = useState(""); const act = useAct();
  const reasons = useMemo(() => DISPUTE_REASONS.map((r) => [r, r] as const), []);
  if (!open) return <div className="box row between"><div><h2>Did something go wrong?</h2><p className="muted">Tell us within {PAYOUT_DELAY_HOURS} hours and we'll pause the payout.</p></div><button className="btn danger" onClick={() => setOpen(true)}>Report a problem</button></div>;
  return <form className="box stack" onSubmit={(e) => { e.preventDefault(); void act.run(async () => { await api("POST", `/bookings/${id}/problem`, { reason, details: text }); await onDone(); }); }}><h2>Report a problem</h2><p>If you're in danger, call 999 or 112 first.</p><Chips label="What happened?" options={reasons} value={reason} onPick={setReason} /><label className="field"><span>Tell us more</span><textarea required minLength={10} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} /></label><Oops>{act.error}</Oops><div className="row"><button className="btn" disabled={act.busy || !reason}>Send report</button><button type="button" className="btn line" onClick={() => setOpen(false)}>Back</button></div></form>;
}
