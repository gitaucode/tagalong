import { type MouseEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { KINDS, type Kind, OFFERS, eatHour, eatWeekday, eatDay, kes } from "../shared";
import { type Person, Icon, MODE, Oops, PlayIcon, Star, api, photo, useLoad, useMe, useTitle, useVoice } from "./lib";

const ART: Record<Kind | "all", [string, string]> = {
  all: ["M4 4h7v7H4zM13 13h7v7h-7z", "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"],
  city: ["M12 12.500a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M12 21.500s7-6.300 7-12a7 7 0 0 0-14 0c0 5.700 7 12 7 12zM12 12.500a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"],
  meals: ["M3 12h18a9 9 0 0 1-6 8H9a9 9 0 0 1-6-8z", "M3 12h18a9 9 0 0 1-6 8H9a9 9 0 0 1-6-8zM9 8.500c-1-1.500 1-2.500 0-4.500M14.500 8.500c-1-1.500 1-2.500 0-4.500"],
  movies: ["M10 9l5 3-5 3z", "M3 5h18v14H3zM10 9l5 3-5 3zM8 22h8"],
  events: ["M3 8a2 2 0 0 1 2-2h9v12H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z", "M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4zM14 6v12"],
  outdoors: ["M12 11l3.500 8h-7z", "M12 4.500L3 19h18zM12 11l-3.500 8M12 11l3.500 8M10.500 2.500l1.500 2 1.500-2"],
  gym: ["M5 8h3v8H5zM16 8h3v8h-3z", "M5 8h3v8H5zM16 8h3v8h-3zM8 12h8M2.500 10v4M21.500 10v4"],
  lang: ["M11 11h10v7h-2v3l-3.500-3H11z", "M8 13.500L5 16v-3H3V4h12v4M11 11h10v7h-2v3l-3.500-3H11z"],
  games: ["M16.500 13a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600z", "M7 6.500h10a5 5 0 0 1 4.700 6.500c-1 4.500-3.700 5-5.200 2.500L15.500 14h-7l-1 1.500c-1.500 2.500-4.200 2-5.200-2.500A5 5 0 0 1 7 6.500zM7.500 9.500v3M6 11h3M16.500 13a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600z"],
  chat: ["M14 3a7 7 0 0 1 7 7h-7z", "M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2zM14 3a7 7 0 0 1 7 7"],
  shop: ["M5 8h14l1 12H4z", "M5 8h14l1 12H4zM9 11V7a3 3 0 0 1 6 0v4"],
};

function Voice({ id, name }: { id: string; name: string }) {
  const v = useVoice(`/media/voice/${id}`);
  return <button type="button" className="voice" aria-label={`${v.on ? "Stop" : "Play"} ${name}'s voice intro`} onClick={v.toggle}><span><PlayIcon on={v.on} />{v.on ? "Playing" : "Listen"}</span></button>;
}

const Heart = ({ on }: { on: boolean }) => <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill={on ? "#e0282e" : "rgba(23,23,26,.45)"} stroke="#fff" strokeWidth="1.800" strokeLinejoin="round"><path d="M12 20.500S3 15 3 8.800A4.800 4.800 0 0 1 12 6.500a4.800 4.800 0 0 1 9 2.300C21 15 12 20.500 12 20.500z" /></svg>;
const place = (p: Person) => (p.mode === "online" ? "Online" : `${p.city}${p.mode === "both" ? " or online" : ""}`);
const only = (p: Person) => (p.accepts === "anyone" ? "" : `${p.accepts === "woman" ? "Women" : "Men"} only`);

export function Card({ p, saved, onSave, onPeek }: { p: Person; saved: boolean; onSave: () => void; onPeek: () => void }) {
  // A plain tap opens the preview. Opening in a new tab still goes to the full page.
  const tap = (e: MouseEvent) => { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); onPeek(); };
  const badge = p.sample ? "Sample" : p.isNew && !p.reviews ? "New" : p.done >= 20 && (p.rating ?? 0) >= 4.8 ? "Top rated" : "";
  return (
    <article className="card">
      <div className="pic">
        <img src={photo(p.photos[0]!)} alt={p.name} loading="lazy" />
        {badge && <span className={`badge${badge === "New" ? "" : badge === "Sample" ? " sample" : " top"}`}>{badge}</span>}
        <button type="button" className="heart" aria-pressed={saved} aria-label={`${saved ? "Remove" : "Save"} ${p.name}`} onClick={onSave}><Heart on={saved} /></button>
        {p.voice && <Voice id={p.id} name={p.name} />}
      </div>
      <div className="info">
        <div className="row between" style={{ gap: 6, flexWrap: "nowrap" }}><h3><Link to={`/p/${p.id}`} aria-haspopup="dialog" onClick={tap}>{p.name}</Link><span>, {p.age}</span></h3>{p.rating && <Star n={p.rating.toFixed(1)} />}</div>
        <div className="row" style={{ gap: "4px 8px", fontSize: 13 }}><span className="tag y">{KINDS[p.kind]}</span><span className="muted">{p.done ? `${p.done} booked` : "Be the first"}</span></div>
        <p className="offer">{p.headline}</p>
        <div><span className="price">{kes(p.price)}</span><span className="muted">/hr</span></div>
        <div className="muted" style={{ fontSize: 13 }}>{place(p)}{only(p) && `, ${only(p).toLowerCase()}`}</div>
      </div>
    </article>
  );
}

const dayText = (day: string, now = Date.now()) => day === eatDay(now) ? "Today" : day === eatDay(now + 86400_000) ? "Tomorrow" : new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });

/** A quick look at someone without leaving the list. */
function Peek({ p, saved, onSave, onClose }: { p: Person; saved: boolean; onSave: () => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), shown = useRef(false);
  const [i, setI] = useState(0);
  const { data } = useLoad<{ person: Person }>(`/companions/${p.id}`);
  const { data: free } = useLoad<{ days: { day: string; times: string[] }[] }>(`/companions/${p.id}/times?hours=${OFFERS[p.kind][0]![1]}`);
  const next = free?.days.find((d) => d.times.length);
  useLayoutEffect(() => { const d = box.current!; d.showModal(); shown.current = true; return () => { shown.current = false; d.close(); }; }, []);
  const close = () => { if (!shown.current) return; shown.current = false; onClose(); }; // Only once, or a double tap would leave the page.
  const turn = (d: number) => setI((n) => (n + d + p.photos.length) % p.photos.length);
  return (
    <dialog ref={box} className="peek" aria-labelledby="peek-name" onCancel={(e) => { e.preventDefault(); close(); }} onClose={(e) => { if (!e.currentTarget.open) close(); }} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="peek-in">
        <div className="pic"><img src={photo(p.photos[i]!)} alt={p.name} />{p.sample && <span className="badge">Sample</span>}
          {p.photos.length > 1 && <><button type="button" className="round prev" aria-label="Previous photo" onClick={() => turn(-1)}><Icon name="back" size={18} /></button><button type="button" className="round next" aria-label="Next photo" onClick={() => turn(1)}><Icon name="next" size={18} /></button><span className="count">{i + 1} of {p.photos.length}</span></>}
          <button type="button" className="heart" aria-pressed={saved} aria-label={`${saved ? "Remove" : "Save"} ${p.name}`} onClick={onSave}><Heart on={saved} /></button>
          {p.voice && <Voice id={p.id} name={p.name} />}
        </div>
        <div className="about">
          <div className="scroll">
            <div><h2 id="peek-name">{p.name}<span>, {p.age}</span></h2>
              <div className="row small" style={{ gap: "4px 12px", marginTop: 4 }}>{p.rating && <Star n={`${p.rating.toFixed(1)} (${p.reviews})`} />}<span className="muted">{p.done ? `${p.done} booked` : "Be the first to book"}</span></div></div>
            <p className="strong">{p.headline}</p>
            <p className="bio">{data?.person.about}</p>
            <div className="row" style={{ gap: 6 }}><span className="tag y">{KINDS[p.kind]}</span><span className="tag">{place(p)}</span><span className="tag">Speaks {p.languages}</span>{only(p) && <span className="tag">{only(p)}</span>}</div>
            <p className="free"><Icon name="calendar" size={18} /><span>{!free ? "Checking free times..." : next ? <>Next free: <b>{dayText(next.day)} at {next.times[0]}</b></> : "No free times this week"}</span></p>
            {p.sample && <p className="small muted">Sample profile. The photo is a stock picture and the details are made up.</p>}
          </div>
          <div className="row between end"><div><span className="price">{kes(p.price)}</span><span className="muted">/hr</span></div><Link className="btn yellow" to={`/p/${p.id}`} replace>View full profile</Link></div>
        </div>
        <button type="button" className="round shut" aria-label="Close" autoFocus onClick={close}><Icon name="close" size={20} /></button>
      </div>
    </dialog>
  );
}

type Shelf = { id: string; title: string; sub: string; list: Person[] };
export function Browse({ side }: { side: "woman" | "man" }) {
  const women = side === "woman";
  const { me } = useMe();
  const { data, error, reload } = useLoad<{ people: Person[]; saved: string[] }>(`/companions?side=${side}`);
  const [params, setParams] = useSearchParams();
  const [mode, setMode] = useState<"all" | "person" | "online">("all"), [max, setMax] = useState(99999), [city, setCity] = useState("");
  const kind = params.get("for") as Kind | null, row = params.get("row");
  const go = useNavigate(), here = useLocation();
  useTitle(women ? "Women" : "Men");
  const pool = useMemo(() => (data?.people ?? []).filter((p) => (mode === "all" || p.mode === "both" || p.mode === mode) && p.price <= max && (!city || p.city === city || p.mode !== "person")), [data, mode, max, city]);
  const cities = useMemo(() => [...new Set((data?.people ?? []).filter((p) => p.mode !== "online").map((p) => p.city))].sort(), [data]);
  const shelves = useMemo<Shelf[]>(() => {
    const now = Date.now(), today = eatHour(now) < 19 ? eatWeekday(eatDay(now)) : -1;
    return [
      { id: "today", title: "Works today", sub: "Send a request now and meet or talk in a few hours", list: pool.filter((p) => p.days.includes(today)) },
      { id: "booked", title: "Most booked", sub: "The people others keep coming back to", list: pool.filter((p) => p.done > 0).sort((a, b) => b.done - a.done) },
      { id: "new", title: "New on Tagalong", sub: "Joined this month, so be one of their first bookings", list: pool.filter((p) => p.isNew) },
      { id: "out", title: "Get out of the house", sub: "City walks, hills, gyms and shopping", list: pool.filter((p) => ["city", "outdoors", "gym", "shop"].includes(p.kind)) },
      { id: "home", title: "Talk from home", sub: "Calls, language practice and games", list: pool.filter((p) => p.mode !== "person") },
      { id: "saved", title: "Your saved people", sub: "Only you can see this", list: pool.filter((p) => data?.saved.includes(p.id)) },
    ].filter((s) => s.list.length);
  }, [pool, data]);
  const save = async (id: string) => {
    if (!me) return go(`/login?next=${encodeURIComponent(here.pathname + here.search)}`);
    await api(data!.saved.includes(id) ? "DELETE" : "POST", `/saved/${id}`).catch(() => {});
    void reload();
  };
  const one = kind && kind in KINDS ? { title: KINDS[kind], list: pool.filter((p) => p.kind === kind) } : shelves.find((s) => s.id === row);
  const count = (n: number) => `${n} ${women ? (n === 1 ? "woman" : "women") : n === 1 ? "man" : "men"}`;
  const cards = (list: Person[]) => list.map((p) => <Card key={p.id} p={p} saved={!!data?.saved.includes(p.id)} onSave={() => void save(p.id)} onPeek={() => go(here.pathname + here.search, { state: { peek: p.id } })} />);
  // The open preview is kept in the browser history, so the phone's back button closes it.
  const peek = data?.people.find((p) => p.id === (here.state as { peek?: string } | null)?.peek);
  return (
    <>
      {peek && <Peek key={peek.id} p={peek} saved={data!.saved.includes(peek.id)} onSave={() => void save(peek.id)} onClose={() => go(-1)} />}
      <div className="cats"><div className="wrap" role="group" aria-label="Activity">
        {(["all", ...Object.keys(KINDS)] as (Kind | "all")[]).map((k) => (
          <button key={k} type="button" aria-pressed={k === "all" ? !one : kind === k} onClick={() => setParams(k === "all" ? {} : { for: k })}>
            <svg aria-hidden="true" width="34" height="34" viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d={ART[k][0]} fill="#ffd233" /><path d={ART[k][1]} stroke="#17171a" strokeWidth="1.400" /></svg>
            {k === "all" ? "Everyone" : KINDS[k]}
          </button>
        ))}
      </div></div>
      <main className="wrap page">
        <div className="row between" style={{ gap: "16px 24px" }}>
          <div className="row" style={{ gap: "0 18px" }}><h1>{women ? "Women" : "Men"} you can book</h1><Link className="link" to={women ? "/men" : "/"}>Browse {women ? "men" : "women"} instead</Link></div>
          <div className="row tools">
            <div className="seg" role="group" aria-label="How you meet">{([["all", "All"], ["person", "In person"], ["online", "Online"]] as const).map(([v, t]) => <button key={v} type="button" aria-pressed={mode === v} onClick={() => setMode(v)}>{t}</button>)}</div>
            {cities.length > 1 && <select className="pill" aria-label="City" value={city} onChange={(e) => setCity(e.target.value)}><option value="">All cities</option>{cities.map((x) => <option key={x}>{x}</option>)}</select>}
            <select className="pill" aria-label="Price an hour" value={max} onChange={(e) => setMax(Number(e.target.value))}><option value={99999}>Any price</option>{[1500, 2000, 2500].map((n) => <option key={n} value={n}>Up to {kes(n)}</option>)}</select>
          </div>
        </div>
        {error && <div className="shelf"><Oops>{error}</Oops></div>}
        {!data && !error && <p className="shelf muted" role="status">Loading...</p>}
        {data && one && <section className="shelf"><div className="row between"><div><h2>{one.title}</h2><p className="sub">{count(one.list.length)}</p></div><button type="button" className="link strong" onClick={() => setParams({})}>Back to everyone</button></div><div className="grid">{cards(one.list)}</div></section>}
        {data && !one && shelves.map((s) => <Rail key={s.id} s={s} onAll={() => setParams({ row: s.id })}>{cards(s.list)}</Rail>)}
        {data && (one ? !one.list.length : !shelves.length) && <div className="box center stack" style={{ marginTop: 34, alignItems: "center", padding: "48px 24px" }}><h2>{data.people.length ? "No one matches that yet" : "The first people are joining now"}</h2><p className="muted">{data.people.length ? "Try another activity or price." : "Check back soon, or be one of the first to offer your time."}</p>{data.people.length ? <button className="btn" onClick={() => { setMode("all"); setMax(99999); setCity(""); setParams({}); }}>Show everyone</button> : <Link className="btn" to="/offer">Offer your time</Link>}</div>}
        <section className="box y row between" style={{ marginTop: 48, padding: "24px 28px" }}><div><h2>Got a few free hours?</h2><p>Set your own price, choose who can book you, and say no whenever you like.</p></div><Link className="btn" to="/offer">Offer your time</Link></section>
      </main>
    </>
  );
}
function Rail({ s, onAll, children }: { s: Shelf; onAll: () => void; children: React.ReactNode }) {
  const rail = useRef<HTMLDivElement>(null);
  const move = (d: number) => rail.current?.scrollBy({ left: d * rail.current.clientWidth * 0.8, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  return (
    <section className="shelf" aria-label={s.title}>
      <div className="row between"><div><h2>{s.title}</h2><p className="sub">{s.sub}</p></div>
        <div className="row" style={{ flexWrap: "nowrap", flex: "none" }}><button type="button" className="link strong" aria-label={`See all: ${s.title}`} onClick={onAll}>See all</button>
          <button type="button" className="round arrows" aria-label={`Scroll back: ${s.title}`} onClick={() => move(-1)}><Icon name="back" size={18} /></button><button type="button" className="round arrows" aria-label={`Scroll on: ${s.title}`} onClick={() => move(1)}><Icon name="next" size={18} /></button></div></div>
      <div className="rail" ref={rail}>{children}</div>
    </section>
  );
}
