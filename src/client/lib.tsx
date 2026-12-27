import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Kind } from "../shared";

export type Me = { id: string; email: string; name: string; gender: "woman" | "man" | null; dob: string | null; idStatus: "none" | "pending" | "approved" | "rejected"; idNote: string; admin: boolean; profile: string | null; unread: number };
export type Person = { id: string; name: string; age: number; gender: "woman" | "man"; city: string; kind: Kind; headline: string; languages: string; price: number; mode: "person" | "online" | "both"; accepts: "anyone" | "woman" | "man"; days: number[]; voice: boolean; photos: string[]; done: number; rating: number | null; reviews: number; isNew: boolean; sample: boolean; about?: string; next?: { day: string; time: string } | null };
export type Booking = {
  id: string; role: "customer" | "companion"; title: string; mode: "person" | "online"; place: string; note: string; callLink: string; startsAt: number; endsAt: number; hours: number; price: number; total: number;
  status: "unpaid" | "requested" | "accepted" | "done" | "expired" | "declined" | "cancelled"; refund: "none" | "needed" | "sent" | "done" | "failed"; other: { id: string; name: string; photo: string | null };
  reviewed: boolean; dispute: { reason: string; details: string; outcome: string | null; note: string } | null; fee?: number; payout?: string; payoutDueAt?: number | null;
};

export async function api<T = { ok: true }>(method: string, path: string, data?: unknown): Promise<T> {
  const file = data instanceof Blob;
  const r = await fetch(`/api${path}`, { method, headers: data === undefined || file ? {} : { "content-type": "application/json" }, body: data === undefined ? undefined : file ? data : JSON.stringify(data) })
    .catch(() => { throw new Error("You seem to be offline. Check your connection and try again."); });
  const out = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok) throw new Error(out.error ?? "Something went wrong. Please try again.");
  return out;
}
export const said = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

/** Loads something and says whether it's still loading or failed. */
// Lists and profiles seen before show at once and are refreshed quietly behind the scenes.
const seen = new Map<string, unknown>();
export function useLoad<T>(path: string | null) {
  const [state, set] = useState<{ data?: T; error?: string; path?: string }>({});
  const reload = useCallback(async () => {
    if (!path) return;
    try { const data = await api<T>("GET", path); if (path.startsWith("/companions") && !path.includes("/times")) seen.set(path, data); set({ data, path }); } catch (e) { seen.delete(path); set((s) => ({ data: s.path === path ? s.data : undefined, error: said(e), path })); }
  }, [path]);
  useEffect(() => { void reload(); }, [reload]);
  return { data: state.path === path ? state.data : path ? (seen.get(path) as T | undefined) : undefined, error: state.path === path ? state.error : undefined, reload };
}
/** Runs an action once at a time and keeps its error message. */
export function useAct() {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const run = useCallback(async (f: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await f(); } catch (e) { setError(said(e)); } finally { setBusy(false); }
  }, []);
  return { busy, error, setError, run };
}

export const MeContext = createContext<{ me: Me | null | undefined; refresh: () => Promise<void> }>({ me: undefined, refresh: async () => {} });
export const useMe = () => useContext(MeContext);
export function useTitle(title: string) { useEffect(() => { document.title = title ? `${title} - Tagalong` : "Tagalong"; }, [title]); }

/** Sample photos are plain files, which skips a database lookup. */
export const photo = (id: string, small = false) => id.startsWith("sample-") ? `/samples/${small ? `small/${id.slice(7)}.webp` : `${id.slice(7)}.jpg`}` : `/media/photo/${id}${small ? "?size=small" : ""}`;
/** The small copy, already loaded by the card, fills the space until the big one arrives. */
export const behind = (id: string) => ({ backgroundImage: `url("${photo(id, true)}")` });
export const when = (at: number, long = false) => new Date(at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", weekday: "short", day: "numeric", month: long ? "long" : "short", hour: "2-digit", minute: "2-digit" });
export const hoursText = (n: number) => (n === 1 ? "1 hour" : `${n} hours`);
export const MODE = { person: "In person", online: "Online", both: "Either way" };

/** Shrinks a photo on the phone. This also removes hidden data such as where it was taken. */
export async function shrink(file: File, max = 1400): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => { throw new Error("We couldn't open that photo. Please try a JPG or PNG."); });
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((done, no) => canvas.toBlob((b) => (b ? done(b) : no(new Error("We couldn't read that photo."))), "image/jpeg", 0.85));
}

const P = (d: string, extra: object = {}) => <path d={d} {...extra} />;
const ICONS: Record<string, ReactNode> = {
  back: P("M15 5l-7 7 7 7"), next: P("M9 5l7 7-7 7"), close: P("M6 6l12 12M18 6L6 18"),
  shield: P("M12 2.500l8 3v6c0 5-3.400 8.500-8 10-4.600-1.500-8-5-8-10v-6zM8.500 12l2.500 2.500 4.500-5"),
  search: P("M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16.500 16.500L21 21"), calendar: P("M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"), message: P("M4 5h16v11H11l-4 4v-4H4z"), person: P("M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.500-6.500 8-6.500s8 2.500 8 6.500"),
};
export const Icon = ({ name, size = 20 }: { name: keyof typeof ICONS | string; size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{ICONS[name]}</svg>
);
export const Star = ({ n }: { n: number | string }) => <span className="star"><svg role="img" aria-label="Rated" width="14" height="14" viewBox="0 0 24 24" fill="#e5a800"><path d="M12 2l3 6.600 7 .8-5.200 4.900 1.400 7.100L12 17.900l-6.200 3.500 1.400-7.100L2 9.400l7-.8z" /></svg>{n}</span>;
export const Face = ({ name, id, large }: { name: string; id: string | null; large?: boolean }) => id ? <img className={`face${large ? " lg" : ""}`} src={photo(id, true)} alt="" /> : <span aria-hidden="true" className={`face${large ? " lg" : ""}`}>{name[0]}</span>;
export const Oops = ({ children }: { children?: ReactNode }) => children ? <p role="alert" className="alert">{children}</p> : null;
export const Wait = ({ error }: { error?: string }) => <div className="wrap page">{error ? <Oops>{error}</Oops> : <p className="muted" role="status">Loading...</p>}</div>;
export function Chips<T extends string | number>({ label, options, value, onPick }: { label: string; options: readonly (readonly [T, string])[]; value: T | T[]; onPick: (v: T) => void }) {
  return <fieldset className="field"><legend>{label}</legend><div className="chips">{options.map(([v, text]) => <button key={v} type="button" aria-pressed={Array.isArray(value) ? value.includes(v) : v === value} onClick={() => onPick(v)}>{text}</button>)}</div></fieldset>;
}

let playing: HTMLAudioElement | null = null;
/** Plays one voice intro at a time. */
export function useVoice(src: string) {
  const [on, setOn] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const toggle = () => {
    if (on) return audio.current?.pause();
    playing?.pause();
    const a = (audio.current ??= new Audio(src));
    a.onpause = a.onended = () => setOn(false);
    playing = a; a.currentTime = 0; setOn(true);
    a.play().catch(() => setOn(false));
  };
  return { on, toggle };
}
export const PlayIcon = ({ on, size = 18 }: { on: boolean; size?: number }) => <svg aria-hidden="true" width={size} height={size} viewBox="0 0 18 18"><circle cx="9" cy="9" r="9" fill="#ffd233" />{on ? <path d="M6 5.500h2v7H6zM10 5.500h2v7h-2z" fill="#17171a" /> : <path d="M7 5.500l5 3.500-5 3.500z" fill="#17171a" />}</svg>;
