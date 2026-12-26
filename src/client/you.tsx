import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { FEE_PERCENT, KINDS, type Kind, PRICE_MAX, PRICE_MIN, kes } from "../shared";
import { Chips, Icon, MODE, Oops, Wait, api, photo, shrink, useAct, useLoad, useMe, useTitle } from "./lib";

const safeNext = (s: string | null) => (s && /^\/(?![/\\])/.test(s) ? s : "/");

export function Login() {
  const [q] = useSearchParams(), go = useNavigate(), { me, refresh } = useMe(), act = useAct();
  const [email, setEmail] = useState(""), [sent, setSent] = useState(false), [code, setCode] = useState("");
  const next = safeNext(q.get("next"));
  useTitle("Log in");
  useEffect(() => { if (me) go(next, { replace: true }); }, [me, go, next]);
  const ask = () => act.run(async () => { const r = await api<{ code?: string }>("POST", "/login/code", { email }); setSent(true); setCode(r.code ?? ""); });
  return (
    <main className="wrap slim page"><div className="box stack" style={{ marginTop: 20 }}>
      {!sent ? <form className="stack" onSubmit={(e) => { e.preventDefault(); void ask(); }}><h1>Log in or join</h1><p className="muted">We'll email you a six-digit code. No password needed.</p><label className="field"><span>Email</span><input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label><Oops>{act.error}</Oops><button className="btn yellow" disabled={act.busy}>Send me a code</button><p className="small muted">By continuing you confirm you're 18 or over and agree to our <Link to="/terms">terms</Link> and <Link to="/privacy">privacy policy</Link>.</p></form>
        : <form className="stack" onSubmit={(e) => { e.preventDefault(); void act.run(async () => { await api("POST", "/login", { email, code }); await refresh(); }); }}><h1>Enter your code</h1><p className="muted">Sent to {email}. It works for 10 minutes.</p><label className="field"><span>Six-digit code</span><input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} style={{ fontSize: 24, letterSpacing: ".3em" }} /></label><Oops>{act.error}</Oops><button className="btn yellow" disabled={act.busy}>Log in</button><button type="button" className="link" onClick={() => { setSent(false); act.setError(""); }}>Use another email or get a new code</button></form>}
    </div></main>
  );
}

function IdPicture({ which, title, hint }: { which: "card" | "selfie"; title: string; hint: string }) {
  const [done, setDone] = useState(false), act = useAct();
  return <div className="stack tight"><label className={`drop${done ? " done" : ""}`}><span>{act.busy ? "Sending..." : done ? `${title} added` : title}<small>{done ? "Tap to change it" : hint}</small></span><input type="file" accept="image/*" capture={which === "selfie" ? "user" : "environment"} disabled={act.busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void act.run(async () => { await api("PUT", `/me/id/${which}`, await shrink(f, 1800)); setDone(true); }); }} /></label><Oops>{act.error}</Oops></div>;
}
/** Name, birthday and ID pictures. Used on the account page and in the sign-up. */
export function IdCheck({ onSent, label = "Send for checking" }: { onSent?: () => void; label?: string }) {
  const { me, refresh } = useMe(), act = useAct();
  const [name, setName] = useState(me?.name ?? ""), [dob, setDob] = useState(me?.dob ?? ""), [gender, setGender] = useState(me?.gender ?? "");
  const [step, setStep] = useState(1);
  if (step === 1) return <form className="stack" onSubmit={(e) => { e.preventDefault(); void act.run(async () => { await api("POST", "/me/details", { name, dob, gender }); setStep(2); }); }}><div className="two"><label className="field"><span>First name</span><input required maxLength={40} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} /></label><label className="field"><span>Date of birth</span><input type="date" required value={dob} onChange={(e) => setDob(e.target.value)} /></label></div><Chips label="I am a" options={[["woman", "Woman"], ["man", "Man"]] as const} value={gender} onPick={setGender} /><Oops>{act.error}</Oops><div><button className="btn yellow" disabled={act.busy || !gender}>Continue</button></div></form>;
  return <div className="stack"><p>Only our safety team sees these. We delete both pictures as soon as you've been checked.</p><div className="two"><IdPicture which="card" title="National ID or passport" hint="The side with your photo" /><IdPicture which="selfie" title="A quick selfie" hint="So we can match it to your ID" /></div><Oops>{act.error}</Oops><div className="row"><button className="btn yellow" disabled={act.busy} onClick={() => void act.run(async () => { await api("POST", "/me/id/send", {}); await refresh(); onSent?.(); })}>{label}</button><button className="btn line" onClick={() => setStep(1)}>Back</button></div></div>;
}

export function Account() {
  const { me, refresh } = useMe(), [q] = useSearchParams(), go = useNavigate(), act = useAct();
  const [sure, setSure] = useState(false);
  useTitle("Account");
  if (!me) return <Wait />;
  const next = q.get("next");
  return (
    <main className="wrap slim page stack big">
      <div><h1>{me.name || "Your account"}</h1><p className="muted">{me.email}</p></div>
      <section className="box stack"><div className="row between"><h2>ID check</h2><span className={`tag ${me.idStatus === "approved" ? "g" : me.idStatus === "rejected" ? "r" : "y"}`}>{{ none: "Not done yet", pending: "Being checked", approved: "Done", rejected: "Needs another try" }[me.idStatus]}</span></div>
        {me.idStatus === "approved" ? <p>You can message and book people.{next && <> <Link to={safeNext(next)}>Carry on where you left off</Link></>}</p> : me.idStatus === "pending" ? <p>We usually finish within a day and email you when it's done. You can browse in the meantime.</p>
          : <><p>Everyone here is checked, so you know who you're meeting. It takes about two minutes, and you only do it once.</p>{me.idStatus === "rejected" && <Oops>{me.idNote}</Oops>}<IdCheck /></>}</section>
      <section className="box row between"><div><h2>Offer your time</h2><p className="muted">{me.profile ? { draft: "Your profile isn't finished.", pending: "Your profile is being checked.", live: "Your profile is live.", paused: "Your profile is paused.", rejected: "Your profile needs a change." }[me.profile] : "Set your price and get booked."}</p></div><Link className="btn line" to="/offer">{me.profile ? "Open profile" : "Get started"}</Link></section>
      {me.admin && <section className="box row between"><h2>Admin</h2><Link className="btn line" to="/admin">Open admin</Link></section>}
      <section className="stack tight"><Oops>{act.error}</Oops><div className="row"><button className="btn line" onClick={() => void act.run(async () => { await api("POST", "/logout", {}); await refresh(); go("/"); })}>Log out</button>{!sure && <button className="link" onClick={() => setSure(true)}>Delete my account</button>}</div>
        {sure && <div className="box stack"><p><b>Delete your account?</b> This removes your profile, photos and messages for good. It can't be undone.</p><div className="row"><button className="btn danger" disabled={act.busy} onClick={() => void act.run(async () => { await api("DELETE", "/me"); await refresh(); go("/"); })}>Yes, delete it</button><button className="btn line" onClick={() => setSure(false)}>Keep my account</button></div></div>}</section>
    </main>
  );
}

function VoiceIntro({ has, onDone }: { has: boolean; onDone: () => Promise<void> }) {
  const [state, setState] = useState<"idle" | "recording" | "ready">("idle"), [left, setLeft] = useState(20), [clip, setClip] = useState<Blob | null>(null), act = useAct();
  const rec = useRef<MediaRecorder | null>(null), url = useRef("");
  useEffect(() => () => { rec.current?.stream.getTracks().forEach((t) => t.stop()); URL.revokeObjectURL(url.current); }, []);
  useEffect(() => { if (state !== "recording") return; if (left <= 0) { rec.current?.stop(); return; } const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t); }, [state, left]);
  const start = () => act.run(async () => {
    if (!navigator.mediaDevices || !window.MediaRecorder) throw new Error("This browser can't record sound. Try Chrome or Safari.");
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => { throw new Error("We need your permission to use the microphone."); });
    const r = new MediaRecorder(stream), parts: Blob[] = [];
    r.ondataavailable = (e) => parts.push(e.data);
    r.onstop = () => { stream.getTracks().forEach((t) => t.stop()); const b = new Blob(parts, { type: r.mimeType }); URL.revokeObjectURL(url.current); url.current = URL.createObjectURL(b); setClip(b); setState("ready"); };
    rec.current = r; setLeft(20); r.start(); setState("recording");
  });
  return <div className="box stack"><div><h3>Voice intro <span className="muted" style={{ fontWeight: 400 }}>Optional</span></h3><p className="muted small">Up to 20 seconds. Say hello and what you like doing.{has && " You already have one."}</p></div>
    {state === "ready" && <audio controls src={url.current} style={{ width: "100%" }} />}
    <Oops>{act.error}</Oops>
    <div className="row">{state === "recording" ? <button type="button" className="btn" onClick={() => rec.current?.stop()}>Stop ({left}s left)</button> : <button type="button" className="btn line" disabled={act.busy} onClick={() => void start()}>{state === "ready" || has ? "Record again" : "Record"}</button>}{state === "ready" && <button type="button" className="btn yellow" disabled={act.busy} onClick={() => void act.run(async () => { await api("PUT", "/profile/voice", clip!); setState("idle"); await onDone(); })}>Use this one</button>}</div></div>;
}

type Mine = { city: string; kind: Kind; headline: string; about: string; languages: string; price: number; mode: "person" | "online" | "both"; accepts: "anyone" | "woman" | "man"; days: string; voice: number; payout_phone: string; status: string; status_note: string };
const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]] as const;
const STEPS = ["Offer", "Limits", "Photos", "ID check", "Done"];

export function Offer() {
  const { me, refresh } = useMe(), act = useAct();
  const { data, error, reload } = useLoad<{ profile: Mine | null; photos: string[] }>(me ? "/profile" : null);
  const [f, setF] = useState({ city: "Nairobi", kind: "" as Kind | "", headline: "", about: "", languages: "English", price: 1500, mode: "both" as Mine["mode"], accepts: "anyone" as Mine["accepts"], days: [6, 0] as number[], payoutPhone: "" });
  const [step, setStep] = useState(1), [agree, setAgree] = useState(false), [saved, setSaved] = useState(false);
  useTitle("Offer your time");
  const p = data?.profile;
  useEffect(() => { if (p) setF({ city: p.city, kind: p.kind, headline: p.headline, about: p.about, languages: p.languages, price: p.price, mode: p.mode, accepts: p.accepts, days: p.days.split(",").map(Number), payoutPhone: p.payout_phone }); }, [p]);
  useEffect(() => { window.scrollTo(0, 0); }, [step]);
  if (me === null) return (
    <main className="wrap mid page"><div className="split"><div className="stack"><h1>Earn from your free time</h1><p style={{ fontSize: 18 }}>Show people your city, be a plus-one, practise a language or just be good company. You choose what, when and with whom.</p><ul className="stack" style={{ marginTop: 6 }}>{[["You set the price", `Anything from ${kes(PRICE_MIN)} to ${kes(PRICE_MAX)} an hour. You keep ${100 - FEE_PERCENT}%.`], ["You set the limits", "Choose who can book you, and decline anyone, any time."], ["Paid to your M-Pesa", "Your payout is processed 48 hours after each booking."], ["Everyone is checked", "Customers show their ID too."]].map(([a, b]) => <li key={a}><h3>{a}</h3><p className="muted">{b}</p></li>)}</ul><div><Link className="btn yellow" to="/login?next=/offer">Get started</Link></div></div><aside className="box y stack"><h2>House rules</h2><p>Friendly company only. No dating and no sexual services.</p><p>Meet in public places.</p><p>Keep chats and payments on Tagalong.</p></aside></div></main>
  );
  if (!me || !data) return <Wait error={error} />;
  const set = (x: Partial<typeof f>) => { setF({ ...f, ...x }); setSaved(false); };
  const save = () => api("PUT", "/profile", f);
  const live = p && p.status !== "draft", keep = Math.round((f.price * (100 - FEE_PERCENT)) / 100);

  const offerPart = <><div className="two"><label className="field"><span>Your city</span><input required maxLength={60} value={f.city} onChange={(e) => set({ city: e.target.value })} /></label><label className="field"><span>Languages you speak</span><input required maxLength={80} value={f.languages} onChange={(e) => set({ languages: e.target.value })} placeholder="English and Swahili" /></label></div>
    <Chips label="What will you do with people?" options={Object.entries(KINDS) as [Kind, string][]} value={f.kind as Kind} onPick={(kind) => set({ kind })} />
    <label className="field"><span>Describe it in one line</span><input required maxLength={60} value={f.headline} onChange={(e) => set({ headline: e.target.value })} placeholder="I'll show you the best street food in town." /><small>{60 - f.headline.length} characters left</small></label>
    <label className="field"><span>About you</span><textarea required minLength={40} maxLength={800} rows={5} value={f.about} onChange={(e) => set({ about: e.target.value })} placeholder="What you enjoy, what people can expect, and anything they should know." /></label></>;
  const limitPart = <><label className="field"><span className="row between"><span>Your price an hour</span><b style={{ fontSize: 20 }}>{kes(f.price)}</b></span><input type="range" min={PRICE_MIN} max={PRICE_MAX} step={100} value={f.price} onChange={(e) => set({ price: Number(e.target.value) })} /></label><p className="box y" style={{ padding: "12px 16px" }}>You keep <b>{kes(keep)}</b> of every hour. We take {FEE_PERCENT}%.</p>
    <Chips label="How you'll meet" options={[["both", MODE.both], ["person", MODE.person], ["online", MODE.online]] as const} value={f.mode} onPick={(mode) => set({ mode })} />
    <Chips label="Who can book you" options={[["anyone", "Anyone"], ["woman", "Women only"], ["man", "Men only"]] as const} value={f.accepts} onPick={(accepts) => set({ accepts })} />
    <Chips label="Days you're free" options={DAYS} value={f.days} onPick={(d) => set({ days: f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d] })} />
    <label className="field"><span>M-Pesa number for your payouts</span><input type="tel" required value={f.payoutPhone} onChange={(e) => set({ payoutPhone: e.target.value })} placeholder="0712 345 678" style={{ maxWidth: 320 }} /><small>Never shown to anyone. Payouts are processed 48 hours after each booking.</small></label></>;
  const photoPart = <><p>Use clear, recent photos where your face is easy to see. No swimwear or revealing pictures.</p><ul className="thumbs">{data.photos.map((x) => <li key={x}><img src={photo(x)} alt="Your photo" /><button type="button" className="round" aria-label="Remove this photo" onClick={() => void act.run(async () => { await api("DELETE", `/profile/photos/${x}`); await reload(); })}><Icon name="close" size={16} /></button></li>)}</ul>
    {data.photos.length < 5 && <label className="drop"><span>{act.busy ? "Sending..." : data.photos.length ? "Add another photo" : "Add your first photo"}<small>Up to 5. The first one goes on your card.</small></span><input type="file" accept="image/*" disabled={act.busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void act.run(async () => { await api("POST", "/profile/photos", await shrink(file)); await reload(); }); }} /></label>}
    <VoiceIntro has={!!p?.voice} onDone={reload} /></>;

  // Already sent in: one page to edit everything.
  if (live) return (
    <main className="wrap slim page stack big"><div className="row between"><h1>Your profile</h1><span className={`tag ${p.status === "live" ? "g" : p.status === "rejected" ? "r" : "y"}`}>{{ pending: "Being checked", live: "Live", paused: "Paused", rejected: "Needs a change" }[p.status]}</span></div>
      {p.status === "rejected" && <div className="stack"><Oops>{p.status_note}</Oops></div>}
      <div className="row">{p.status === "live" && <><Link className="btn line" to={`/p/${me.id}`}>See it as others do</Link><button className="btn line" disabled={act.busy} onClick={() => void act.run(async () => { await api("POST", "/profile/status", { status: "paused" }); await reload(); await refresh(); })}>Pause bookings</button></>}{p.status === "paused" && <button className="btn yellow" disabled={act.busy} onClick={() => void act.run(async () => { await api("POST", "/profile/status", { status: "live" }); await reload(); await refresh(); })}>Go live again</button>}</div>
      {me.idStatus === "none" || me.idStatus === "rejected" ? <section className="box stack"><h2>ID check</h2>{me.idNote && <Oops>{me.idNote}</Oops>}<IdCheck /></section> : null}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void act.run(async () => { await save(); if (p.status === "rejected") await api("POST", "/profile/status", { status: "pending" }); await reload(); await refresh(); setSaved(true); }); }}><h2>Your offer</h2>{offerPart}<h2 style={{ marginTop: 12 }}>Price and limits</h2>{limitPart}<Oops>{act.error}</Oops>{saved && <p className="alert good" role="status">Saved.</p>}<div><button className="btn yellow" disabled={act.busy}>{p.status === "rejected" ? "Save and send again" : "Save changes"}</button></div><p className="small muted">New wording and photos are checked before they show. Price, days and limits change straight away.</p></form>
      <section className="stack"><h2>Photos and voice</h2>{photoPart}</section></main>
  );

  return (
    <main className="wrap slim page stack"><ol className="steps" aria-label="Steps">{STEPS.map((s, i) => <li key={s} className={i < step ? "on" : ""} aria-current={i + 1 === step ? "step" : undefined}>{s}</li>)}</ol>
      {step === 1 && <form className="stack" onSubmit={(e) => { e.preventDefault(); setStep(2); }}><h1>What will you offer?</h1>{offerPart}<div><button className="btn yellow" disabled={!f.kind}>Continue</button></div></form>}
      {step === 2 && <form className="stack" onSubmit={(e) => { e.preventDefault(); void act.run(async () => { await save(); await reload(); setStep(3); }); }}><h1>You decide the limits</h1><p className="muted">You can turn down any booking, for any reason.</p>{limitPart}<Oops>{act.error}</Oops><div className="row"><button className="btn yellow" disabled={act.busy || !f.days.length}>Continue</button><button type="button" className="btn line" onClick={() => setStep(1)}>Back</button></div></form>}
      {step === 3 && <><h1>Let people see and hear you</h1>{photoPart}<Oops>{act.error}</Oops><div className="row"><button className="btn yellow" disabled={!data.photos.length} onClick={() => setStep(me.idStatus === "none" || me.idStatus === "rejected" ? 4 : 5)}>Continue</button><button className="btn line" onClick={() => setStep(2)}>Back</button></div></>}
      {step === 4 && <><h1>Your ID</h1><p className="muted">Everyone here is checked, customers too. Your ID never appears on your profile.</p><IdCheck label="Continue" onSent={() => setStep(5)} /></>}
      {step === 5 && <><h1>Ready to send</h1><label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>I'm offering friendly company only. No dating and no sexual services, and I'll meet people in public places.</span></label><Oops>{act.error}</Oops><div className="row"><button className="btn yellow" disabled={!agree || act.busy} onClick={() => void act.run(async () => { await api("POST", "/profile/status", { status: "pending" }); await refresh(); await reload(); })}>Send for checking</button><button className="btn line" onClick={() => setStep(3)}>Back</button></div><p className="muted">We check every profile by hand, usually within a day, and email you when it's live.</p></>}
    </main>
  );
}
