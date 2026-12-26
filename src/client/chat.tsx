import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, useParams } from "react-router-dom";
import { REPORT_REASONS } from "../shared";
import { Chips, Face, Icon, Oops, Wait, api, said, useAct, useLoad, useMe, useTitle, when } from "./lib";
import { StatusTag } from "./book";

type Thread = { id: string; other_id: string; name: string; customer: number; photo: string | null; at: number; last: string | null; unread: number };
type Msg = { id: number; from: "me" | "them" | "note"; body: string; at: number };

export function Messages() {
  const { thread } = useParams();
  const { data, error, reload } = useLoad<{ threads: Thread[] }>("/threads");
  useTitle("Messages");
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) void reload(); }, 15000); return () => clearInterval(t); }, [reload]);
  if (!data) return <Wait error={error} />;
  const open = data.threads.find((t) => t.id === thread);
  return (
    <main className={`wrap talk${thread ? " open" : ""}`}>
      <section className="list" aria-label="Conversations"><h1 style={{ marginBottom: 14, fontSize: 26 }}>Messages</h1>
        {data.threads.map((t) => <NavLink key={t.id} to={`/messages/${t.id}`} className={({ isActive }) => `${isActive ? "active" : ""}${t.unread && t.id !== thread ? " unread" : ""}`}><Face name={t.name} id={t.photo} /><div style={{ minWidth: 0, flex: 1 }}><b>{t.name}</b><p>{t.last ?? "Say hello"}</p></div></NavLink>)}
        {!data.threads.length && <p className="muted">Your chats show up here. Open someone's profile and choose "Message first".</p>}</section>
      {open ? <Room key={open.id} t={open} onChange={reload} /> : <section className="room" style={{ alignItems: "center", justifyContent: "center" }}><p className="muted">{thread ? "Loading..." : "Pick a chat to open it."}</p></section>}
    </main>
  );
}

function Room({ t, onChange }: { t: Thread; onChange: () => Promise<void> }) {
  const [msgs, setMsgs] = useState<Msg[]>([]), [info, setInfo] = useState<{ booking: { id: string; title: string; startsAt: number; status: "requested" | "accepted" } | null; closed: boolean } | null>(null);
  const [draft, setDraft] = useState(""), [problem, setProblem] = useState(""), [reporting, setReporting] = useState(false);
  const last = useRef(0), end = useRef<HTMLDivElement>(null), act = useAct(), { refresh } = useMe();
  const pull = useCallback(async () => {
    try {
      const r = await api<{ messages: Msg[]; booking: { id: string; title: string; startsAt: number; status: "requested" | "accepted" } | null; closed: boolean }>("GET", `/threads/${t.id}?after=${last.current}`);
      setInfo({ booking: r.booking, closed: r.closed }); setProblem("");
      const fresh = r.messages.filter((m) => m.id > last.current);
      if (fresh.length) { last.current = fresh.at(-1)!.id; setMsgs((x) => [...x, ...fresh]); void onChange(); void refresh(); }
    } catch (e) { setProblem(said(e)); }
  }, [t.id, onChange, refresh]);
  useEffect(() => { void pull(); const timer = setInterval(() => { if (!document.hidden) void pull(); }, 4000); return () => clearInterval(timer); }, [pull]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs.length]);
  const send = () => act.run(async () => { const body = draft.trim(); if (!body) return; await api("POST", `/threads/${t.id}`, { body }); setDraft(""); await pull(); });
  return (
    <section className="room" aria-label={`Chat with ${t.name}`}>
      <header className="row between"><div className="row" style={{ gap: 10, flexWrap: "nowrap" }}><Link className="back only-phone" to="/messages" aria-label="All messages"><Icon name="back" /></Link><Face name={t.name} id={t.photo} /><b style={{ fontSize: 17 }}>{t.customer ? <Link to={`/p/${t.other_id}`} style={{ textDecoration: "none" }}>{t.name}</Link> : t.name}</b></div>
        {!info?.closed && <button className="btn danger sm" aria-expanded={reporting} onClick={() => setReporting(!reporting)}>Report or block</button>}</header>
      {info?.booking && <Link to={`/bookings/${info.booking.id}`} className="row between" style={{ padding: "10px 16px", background: "#fafafb", borderBottom: "1px solid var(--line)", textDecoration: "none", fontSize: 15 }}><span><b>{info.booking.title}</b>, {when(info.booking.startsAt)}</span><StatusTag s={info.booking.status} /></Link>}
      {reporting && <Report t={t} onDone={async () => { setReporting(false); await pull(); }} />}
      <div className="msgs" role="log"><p className="tip">Keep chats and payments on Tagalong. That's how we can refund you or step in if something goes wrong.</p>{msgs.map((m) => <p key={m.id} className={m.from}>{m.body}</p>)}<div ref={end} /></div>
      {(act.error || problem) && <div style={{ padding: "0 16px 12px" }}><Oops>{act.error || problem}</Oops></div>}
      {info?.closed ? <p className="center" style={{ padding: 18, borderTop: "1px solid var(--line)" }}>This chat is closed.</p> : <form onSubmit={(e) => { e.preventDefault(); void send(); }}><input aria-label="Message" value={draft} maxLength={1000} onChange={(e) => setDraft(e.target.value)} placeholder="Write a message" /><button className="btn yellow" disabled={act.busy || !draft.trim()}>Send</button></form>}
    </section>
  );
}
function Report({ t, onDone }: { t: Thread; onDone: () => Promise<void> }) {
  const [reason, setReason] = useState(""), [details, setDetails] = useState(""); const act = useAct();
  return <div className="stack tight" style={{ padding: 16, background: "#fdf3f3", borderBottom: "1px solid #f0d5d5", overflowY: "auto" }}><Chips label="What happened?" options={REPORT_REASONS.map((r) => [r, r] as const)} value={reason} onPick={setReason} /><label className="field"><span>Details <span className="muted" style={{ fontWeight: 400 }}>Optional</span></span><textarea maxLength={1000} rows={2} style={{ minHeight: 60 }} value={details} onChange={(e) => setDetails(e.target.value)} /></label><Oops>{act.error}</Oops><div className="row"><button className="btn" disabled={!reason || act.busy} onClick={() => void act.run(async () => { await api("POST", "/reports", { user: t.other_id, reason, details }); await onDone(); })}>Report and block</button><span className="small">{t.name} won't be told who reported them. In danger? Call 999 or 112.</span></div></div>;
}
