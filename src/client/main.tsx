import "@fontsource-variable/inter";
import "./style.css";
import { StrictMode, useCallback, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { type Me, Icon, MeContext, Wait, api, useMe } from "./lib";
import { Browse } from "./browse";
import { BookingPage, Bookings, Confirm, Profile } from "./book";
import { Messages } from "./chat";
import { Account, Login, Offer } from "./you";
import { Admin } from "./admin";
import { Help, How, Privacy, Safety, Terms } from "./info";

const Logo = () => <Link to="/" className="logo"><svg aria-hidden="true" width="38" height="30" viewBox="0 0 38 30"><path fill="#ffd233" d="M12 0h5a12 12 0 0 1 0 24h-6l-8 5 1.500-7.600A12 12 0 0 1 12 0z" /><path fill="#17171a" stroke="#fff" strokeWidth="2.500" d="M28 12a7.500 7.500 0 0 1 6 12l1.200 4.600-5-1.900A7.500 7.500 0 1 1 28 12z" /></svg>Tagalong</Link>;

function Need({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const { me } = useMe(), at = useLocation();
  if (me === undefined) return <Wait />;
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(at.pathname + at.search)}`} replace />;
  if (admin && !me.admin) return <Navigate to="/" replace />;
  return children;
}

function Footer() {
  const side = useLocation().pathname === "/men" ? "/men" : "/";
  const cols: [string, [string, string][]][] = [
    ["Find company", [["/", "Women"], ["/men", "Men"], [`${side}?for=city`, "City guides"], [`${side}?for=meals`, "Meals"], [`${side}?for=chat`, "Chat or call"]]],
    ["About", [["/how", "How it works"], ["/offer", "Offer your time"], ["/safety", "Staying safe"], ["/help", "Help"]]],
  ];
  return (
    <footer className="foot" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) window.scrollTo(0, 0); }}><div className="wrap">
      <div className="top">
        <div className="intro"><Logo /><p>Friendly company, in person or online. No dating or sexual services. Everyone is 18 or over and ID checked.</p></div>
        {cols.map(([title, links]) => <nav key={title} aria-label={title}><h2>{title}</h2>{links.map(([to, text]) => <Link key={text} to={to}>{text}</Link>)}</nav>)}
      </div>
      <div className="end"><span>© {new Date().getFullYear()} Tagalong</span><span><Link to="/terms">Terms</Link><Link to="/privacy">Privacy</Link></span></div>
    </div></footer>
  );
}

function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [test, setTest] = useState(false);
  const refresh = useCallback(async () => { try { const r = await api<{ user: Me | null; test: boolean }>("GET", "/me"); setMe(r.user); setTest(r.test); } catch { setMe((m) => m ?? null); } }, []);
  const { pathname } = useLocation();
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { if (!pathname.startsWith("/messages")) window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => { document.body.classList.toggle("app", !!me); }, [me]);
  const dot = me && me.unread > 0 ? <span className="dot" aria-label={`${me.unread} unread`}>{me.unread}</span> : null;
  return (
    <MeContext.Provider value={{ me, refresh }}>
      {test && !pathname.startsWith("/messages") && <p className="testbar">Test version. Payments here aren't real.</p>}
      <header className="nav"><div className="wrap"><Logo /><nav aria-label="Main">
        {me ? <><NavLink to="/bookings">Bookings</NavLink><NavLink to="/messages">Messages{dot}</NavLink><NavLink to="/account">Account</NavLink></> : <><NavLink to="/how">How it works</NavLink><NavLink to="/safety">Safety</NavLink></>}
        <Link className="btn sm" to="/offer">{me?.profile ? "My profile" : "Offer your time"}</Link>{me === null && <Link className="btn line sm" to="/login">Log in</Link>}
      </nav></div></header>
      <Routes>
        <Route path="/" element={<Browse key="w" side="woman" />} /><Route path="/men" element={<Browse key="m" side="man" />} />
        <Route path="/p/:id" element={<Profile />} /><Route path="/book/:id" element={<Need><Confirm /></Need>} />
        <Route path="/bookings" element={<Need><Bookings /></Need>} /><Route path="/bookings/:id" element={<Need><BookingPage /></Need>} />
        <Route path="/messages/:thread?" element={<Need><Messages /></Need>} /><Route path="/offer" element={<Offer />} />
        <Route path="/account" element={<Need><Account /></Need>} /><Route path="/login" element={<Login />} /><Route path="/admin" element={<Need admin><Admin /></Need>} />
        <Route path="/how" element={<How />} /><Route path="/safety" element={<Safety />} /><Route path="/help" element={<Help />} /><Route path="/terms" element={<Terms />} /><Route path="/privacy" element={<Privacy />} />
        <Route path="*" element={<main className="wrap page center stack" style={{ alignItems: "center" }}><h1>We can't find that page</h1><Link className="btn" to="/">Go to the start</Link></main>} />
      </Routes>
      {!pathname.startsWith("/messages") && <Footer />}
      {me && <nav className="tabs" aria-label="App">{([["/", "search", "Browse"], ["/bookings", "calendar", "Bookings"], ["/messages", "message", "Messages"], ["/account", "person", "Account"]] as const).map(([to, icon, t]) => <NavLink key={to} to={to} end={to === "/"}><Icon name={icon} size={24} />{t}{to === "/messages" && dot}</NavLink>)}</nav>}
    </MeContext.Provider>
  );
}
createRoot(document.getElementById("root")!).render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>);
