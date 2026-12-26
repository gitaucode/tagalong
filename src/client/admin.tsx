import { useState } from "react";
import { KINDS, type Kind, kes } from "../shared";
import { MODE, Oops, Wait, api, photo, useAct, useLoad, useTitle, when } from "./lib";

type Row = Record<string, any>;
type Data = { ids: Row[]; profiles: Row[]; disputes: Row[]; reports: Row[]; payouts: Row[]; refunds: Row[] };
const TABS = [["ids", "IDs"], ["profiles", "Profiles"], ["disputes", "Problems"], ["reports", "Reports"], ["payouts", "Payouts"], ["refunds", "Refunds"]] as const;

/** Yes, or no with a reason. */
function Decide({ yes, no, path, body, onDone, blocked }: { yes: string; no: string; path: string; body: (ok: boolean, note: string) => unknown; onDone: () => Promise<void>; blocked?: string }) {
  const [note, setNote] = useState(""), act = useAct();
  const go = (ok: boolean) => act.run(async () => { await api("POST", path, body(ok, note)); await onDone(); });
  return <div className="stack tight"><label className="field"><span>Reason <span className="muted" style={{ fontWeight: 400 }}>They'll see this</span></span><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>{blocked && <p className="small muted">{blocked}</p>}<Oops>{act.error}</Oops><div className="row"><button className="btn sm" disabled={act.busy || !!blocked} onClick={() => void go(true)}>{yes}</button><button className="btn danger sm" disabled={act.busy || !note.trim()} onClick={() => void go(false)}>{no}</button></div></div>;
}
const Go = ({ label, path, onDone, danger, ask }: { label: string; path: string; onDone: () => Promise<void>; danger?: boolean; ask?: string }) => {
  const act = useAct(), [sure, setSure] = useState(false);
  const run = () => void act.run(async () => { await api("POST", path, {}); await onDone(); });
  return <div className="stack tight">{sure ? <div className="row"><span className="strong">{ask}</span><button className="btn danger sm" disabled={act.busy} onClick={run}>Yes</button><button className="btn line sm" onClick={() => setSure(false)}>No</button></div> : <button className={`btn sm ${danger ? "danger" : ""}`} disabled={act.busy} onClick={() => (ask ? setSure(true) : run())}>{label}</button>}<Oops>{act.error}</Oops></div>;
};

export function Admin() {
  useTitle("Admin");
  const { data, error, reload } = useLoad<Data>("/admin/overview");
  const [tab, setTab] = useState<keyof Data>("ids");
  if (!data) return <Wait error={error} />;
  const empty = !data[tab].length && <p className="muted">Nothing waiting here.</p>;
  return (
    <main className="wrap mid page stack"><h1>Admin</h1><div className="chips" role="group" aria-label="Lists">{TABS.map(([k, t]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>{t} {data[k].length > 0 && `(${data[k].length})`}</button>)}</div>{empty}
      {tab === "ids" && data.ids.map((u) => <article key={u.id} className="box stack"><div><h2>{u.name}, {u.age}</h2><p className="muted">{u.gender}, born {u.dob}, {u.email}</p></div><div className="two">{(["card", "selfie"] as const).map((w) => <a key={w} href={`/api/admin/id/${u.id}/${w}`} target="_blank" rel="noreferrer"><img src={`/api/admin/id/${u.id}/${w}`} alt={w === "card" ? "ID" : "Selfie"} style={{ width: "100%", height: 260, objectFit: "contain", background: "var(--soft)", borderRadius: 12 }} /></a>)}</div><p className="small muted">Check the name, the birthday (18 or over) and that the faces match. Both pictures are deleted once you decide.</p><Decide yes="Approve" no="Ask for new pictures" path={`/admin/id/${u.id}`} body={(approve, note) => ({ approve, note })} onDone={reload} /></article>)}
      {tab === "profiles" && data.profiles.map((p) => <article key={p.id} className="box stack"><div><h2>{p.name}, {p.age}</h2><p className="muted">{KINDS[p.kind as Kind]}, {p.city}, {kes(p.price)} an hour, {MODE[p.mode as "both"]}, speaks {p.languages}</p></div><ul className="thumbs">{String(p.photos ?? "").split(",").filter(Boolean).map((x) => <li key={x}><img src={photo(x)} alt="" /></li>)}</ul><p className="strong">{p.headline}</p><p style={{ whiteSpace: "pre-line" }}>{p.about}</p>{!!p.voice && <audio controls preload="none" src={`/media/voice/${p.id}`} />}<Decide yes="Put live" no="Send back" path={`/admin/profile/${p.id}`} body={(approve, note) => ({ approve, note })} onDone={reload} blocked={p.id_status === "approved" ? undefined : "Check this person's ID first."} /></article>)}
      {tab === "disputes" && data.disputes.map((d) => <article key={d.id} className="box stack"><div><h2>{d.reason}</h2><p className="muted">{d.customer} booked {d.companion}: {d.title}, {when(d.startsAt)}, {kes(d.total)}</p></div><p style={{ whiteSpace: "pre-line" }}>{d.details}</p><Dispute id={d.id} onDone={reload} /></article>)}
      {tab === "reports" && data.reports.map((r) => <article key={r.id} className="box stack"><div><h2>{r.reason}</h2><p className="muted">{r.reporter} reported {r.reported}, {when(r.at)}. {r.total} in total about {r.reported}.</p></div>{r.details && <p>{r.details}</p>}<div className="row"><Go label="Mark as handled" path={`/admin/report/${r.id}/close`} onDone={reload} /><Go danger label={`Close ${r.reported}'s account`} ask="Close it and refund their upcoming bookings?" path={`/admin/ban/${r.reportedId}`} onDone={reload} /></div></article>)}
      {tab === "payouts" && data.payouts.map((b) => <article key={b.id} className="box row between"><div><h2>{kes(b.total - b.fee)} to {b.name}</h2><p className="muted">{b.title}, due {when(b.due)}{b.status !== "ready" && `, ${b.status}`}</p></div>{b.status !== "sending" && <Go label={b.status === "failed" ? "Try again" : "Send payout"} path={`/admin/payout/${b.id}`} onDone={reload} />}</article>)}
      {tab === "refunds" && data.refunds.map((b) => <article key={b.id} className="box row between"><div><h2>{kes(b.total)} to {b.name}</h2><p className="muted">{b.title}, {b.status === "sent" ? "being processed by Paystack" : b.status}</p></div>{b.status !== "sent" && <Go label="Try again" path={`/admin/refund/${b.id}`} onDone={reload} />}</article>)}
    </main>
  );
}
function Dispute({ id, onDone }: { id: string; onDone: () => Promise<void> }) {
  const [note, setNote] = useState(""), act = useAct();
  const go = (outcome: string) => void act.run(async () => { await api("POST", `/admin/dispute/${id}`, { outcome, note }); await onDone(); });
  return <div className="stack tight"><label className="field"><span>Your decision, in a sentence <span className="muted" style={{ fontWeight: 400 }}>Both people see this</span></span><input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></label><Oops>{act.error}</Oops><div className="row"><button className="btn sm" disabled={!note.trim() || act.busy} onClick={() => go("refund")}>Refund the customer</button><button className="btn line sm" disabled={!note.trim() || act.busy} onClick={() => go("payout")}>Pay the companion</button></div></div>;
}
