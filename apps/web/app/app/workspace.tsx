"use client";

import { useQuery } from "@tanstack/react-query";
import { signOut } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowUpRight, AudioLines, Bell, CircleUserRound, Home, Menu, MessageCircle, Moon, Plus, Settings, Sun, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import VoiceSphere from "@/components/voice/VoiceSphere";
import { type Companion, type Conversation, dateLabel, readJson } from "./types";

type View = "companion" | "conversation" | "create" | "settings" | "usage" | "account";
type Theme = "dark" | "light";
const companionsPerPage = 3;
const conversationsPerPage = 2;

export default function Workspace({ initialView = "companion" }: { initialView?: View }) {
  const router = useRouter();
  const [view, setView] = useState<View>(initialView);
  const [theme, setTheme] = useState<Theme>("dark");
  const [selectedCompanion, setSelectedCompanion] = useState<string | null>(null);
  const [selectedConversation, setSelectedConversation] = useState<string | null>(null);
  const [companionPage, setCompanionPage] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftNature, setDraftNature] = useState("");
  const [draftStyle, setDraftStyle] = useState("");
  const startLock = useRef(false);
  const closeMenuRef = useRef<HTMLButtonElement>(null);
  const notificationRef = useRef<HTMLDivElement>(null);
  const companions = useQuery({ queryKey: ["companions"], queryFn: async () => readJson<Companion[]>(await fetch("/api/companions")) });
  const conversations = useQuery({ queryKey: ["conversations"], queryFn: async () => readJson<Conversation[]>(await fetch("/api/conversations?limit=20")) });
  const account = useQuery({ queryKey: ["account-session"], enabled: view === "account", queryFn: async () => readJson<{ user?: { email?: string } }>(await fetch("/api/auth/session")) });

  useEffect(() => {
    if (window.localStorage.getItem("vela-theme") === "light") requestAnimationFrame(() => setTheme("light"));
  }, []);
  useEffect(() => {
    if (!menuOpen && !notificationsOpen) return;
    if (menuOpen) closeMenuRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") { setMenuOpen(false); setNotificationsOpen(false); } };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen, notificationsOpen]);
  useEffect(() => {
    if (!notificationsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!notificationRef.current?.contains(event.target as Node)) setNotificationsOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [notificationsOpen]);

  const effectiveCompanion = selectedCompanion ?? companions.data?.[0]?.id;
  const selected = companions.data?.find((item) => item.id === effectiveCompanion);
  const recent = conversations.data?.find((item) => item.id === selectedConversation);
  const companionPages = Math.ceil((companions.data?.length ?? 0) / companionsPerPage);
  const historyPages = Math.ceil((conversations.data?.length ?? 0) / conversationsPerPage);
  function changeTheme() { const next = theme === "dark" ? "light" : "dark"; setTheme(next); window.localStorage.setItem("vela-theme", next); }
  function navigate(next: View) { setView(next); setMenuOpen(false); setNotificationsOpen(false); if (next !== "account" && initialView === "account") window.history.replaceState(null, "", "/app"); }
  function chooseCompanion(id: string) { setSelectedCompanion(id); setSelectedConversation(null); setStartError(null); navigate("companion"); }
  function chooseConversation(id: string) { setSelectedConversation(id); navigate("conversation"); }
  async function start() {
    if (!selected || startLock.current) return;
    startLock.current = true; setStarting(true); setStartError(null);
    try {
      const result = await readJson<{ conversationId: string }>(await fetch("/api/conversations", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companionId: selected.id }),
      }));
      router.push(`/app/conversations/${result.conversationId}`);
    } catch (error) {
      setStartError(error instanceof Error ? error.message : "Could not start the conversation. Try again.");
      startLock.current = false; setStarting(false);
    }
  }

  return <main className="workspace" data-theme={theme}>
    <div className="workspace-mobile-bar"><Link className="workspace-brand" href="/app"><span className="workspace-brand-mark"><AudioLines size={17} /></span>Vela</Link><button type="button" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu size={22} /></button></div>
    {menuOpen && <button type="button" className="workspace-scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}
    <aside className={`workspace-sidebar ${menuOpen ? "is-open" : ""}`} aria-label="Workspace navigation">
      <div className="workspace-sidebar-top"><Link className="workspace-brand" href="/app" onClick={() => navigate("companion")}><span className="workspace-brand-mark"><AudioLines size={17} /></span>Vela</Link><button ref={closeMenuRef} type="button" className="workspace-menu-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}><X size={20} /></button></div>
      <nav className="workspace-nav" aria-label="Workspace">
        <button type="button" className={`workspace-nav-item ${view === "companion" ? "is-selected" : ""}`} onClick={() => navigate("companion")}><Home size={18} />Dashboard</button>
        <h2 className="workspace-nav-heading">Companions</h2>
        {companions.isPending && <p className="workspace-list-note">Loading companions…</p>}
        {companions.isError && <div className="workspace-list-note" role="alert">Couldn’t load companions. <button type="button" onClick={() => void companions.refetch()}>Retry</button></div>}
        {companions.data?.length === 0 && <p className="workspace-list-note">No companions are available yet.</p>}
        {companions.data?.slice(companionPage * companionsPerPage, (companionPage + 1) * companionsPerPage).map((item) => <button type="button" key={item.id} className={`workspace-nav-item ${view === "companion" && effectiveCompanion === item.id ? "is-companion-selected" : ""}`} onClick={() => chooseCompanion(item.id)} aria-current={view === "companion" && effectiveCompanion === item.id ? "page" : undefined}><span className="workspace-avatar">{item.name.charAt(0)}</span>{item.name}</button>)}
        {companionPages > 1 && <div className="workspace-list-pager"><button type="button" onClick={() => setCompanionPage(Math.max(0, companionPage - 1))} disabled={companionPage === 0} aria-label="Previous companions">‹</button><span>{companionPage + 1} / {companionPages}</span><button type="button" onClick={() => setCompanionPage(Math.min(companionPages - 1, companionPage + 1))} disabled={companionPage >= companionPages - 1} aria-label="Next companions">›</button></div>}
        <button type="button" className={`workspace-nav-item workspace-create-link ${view === "create" ? "is-selected" : ""}`} onClick={() => navigate("create")}><Plus size={17} />Create my own</button>
        <h2 className="workspace-nav-heading workspace-history-heading">Recent conversations</h2>
        {conversations.isPending && <p className="workspace-list-note">Loading conversations…</p>}
        {conversations.isError && <div className="workspace-list-note" role="alert">Couldn’t load conversations. <button type="button" onClick={() => void conversations.refetch()}>Retry</button></div>}
        {conversations.data?.length === 0 && <p className="workspace-list-note">Your conversations will appear here.</p>}
        {conversations.data?.slice(historyPage * conversationsPerPage, (historyPage + 1) * conversationsPerPage).map((item) => <button type="button" key={item.id} className={`workspace-nav-item workspace-recent ${view === "conversation" && selectedConversation === item.id ? "is-selected" : ""}`} onClick={() => chooseConversation(item.id)} aria-current={view === "conversation" && selectedConversation === item.id ? "page" : undefined}><MessageCircle size={17} /><span><strong>{item.companionName}</strong><small>{dateLabel(item.startedAt)}</small></span></button>)}
        {historyPages > 1 && <div className="workspace-list-pager"><button type="button" onClick={() => setHistoryPage(Math.max(0, historyPage - 1))} disabled={historyPage === 0} aria-label="Previous conversations">‹</button><span>{historyPage + 1} / {historyPages}</span><button type="button" onClick={() => setHistoryPage(Math.min(historyPages - 1, historyPage + 1))} disabled={historyPage >= historyPages - 1} aria-label="Next conversations">›</button></div>}
      </nav>
      <div className="workspace-sidebar-bottom"><button type="button" className={`workspace-nav-item ${view === "settings" ? "is-selected" : ""}`} onClick={() => navigate("settings")}><Settings size={18} />Settings</button><div className="workspace-usage-card"><span>Free plan</span><strong>10 minutes to talk</strong><p>Usage details will appear here.</p><button type="button" onClick={() => navigate("usage")}>View usage and plans <ArrowUpRight size={15} /></button></div></div>
    </aside>
    <div className="workspace-right">
      <header className="workspace-topbar"><span className="workspace-topbar-title">{view === "companion" ? "Dashboard" : view === "conversation" ? "Conversation" : view === "create" ? "Create a companion" : view === "settings" ? "Settings" : view === "usage" ? "Usage and plans" : "Account"}</span><div className="workspace-top-actions"><button type="button" className="workspace-icon-button" onClick={changeTheme} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} title={theme === "dark" ? "Light mode" : "Dark mode"}>{theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}</button><div className="workspace-notification-anchor" ref={notificationRef}><button type="button" className="workspace-icon-button" aria-label="Notifications" aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen(!notificationsOpen)}><Bell size={19} /></button>{notificationsOpen && <div className="workspace-notifications" role="region" aria-label="Notifications"><h2>Notifications</h2><p>No notifications yet.</p><small>Companion updates will appear here when notifications are available.</small></div>}</div><Link className="workspace-profile-button" href="/app/account" aria-label="Open account page" title="Account"><CircleUserRound size={23} /></Link></div></header>
      <section className="workspace-main" aria-live="polite">
        {view === "conversation" && recent && <div className="workspace-detail"><button type="button" onClick={() => navigate("companion")} className="workspace-back"><ArrowLeft size={16} /> Back to companions</button><span className="workspace-detail-icon"><MessageCircle size={25} /></span><h1>Conversation with {recent.companionName}</h1><p className="workspace-date">{dateLabel(recent.startedAt)}</p><dl><div><dt>Status</dt><dd>{recent.status === "ACTIVE" ? "Active" : recent.status === "COMPLETED" ? "Completed" : "Interrupted"}</dd></div><div><dt>Summary</dt><dd>{recent.summary?.trim() || "No summary saved for this conversation."}</dd></div></dl>{recent.status === "ACTIVE" && <Link className="workspace-primary" href={`/app/conversations/${recent.id}`}>Return to live conversation <ArrowUpRight size={18} /></Link>}</div>}
        {view === "companion" && selected && <div className="workspace-companion"><p className="workspace-intro">Your companion</p><h1>{selected.name}</h1><VoiceSphere /><h2>What’s on your mind?</h2><p className="workspace-nature">{selected.nature}</p><div className="workspace-style"><span>Communication style</span><strong>{selected.communicationStyle}</strong></div><button type="button" className="workspace-primary" onClick={start} disabled={starting}>{starting ? "Starting conversation…" : "Start conversation"}<ArrowUpRight size={18} /></button>{startError && <p className="workspace-error" role="alert">{startError}</p>}</div>}
        {view === "companion" && !selected && <div className="workspace-empty"><VoiceSphere className="voice-orb-small" /><h1>{companions.isPending ? "Finding your companions…" : companions.isError ? "Couldn’t load companions" : "No companions available"}</h1><p>{companions.isError ? "Use Retry in the sidebar to load your companions." : "New companions will appear here when they’re available."}</p></div>}
        {view === "create" && <div className="workspace-panel"><p className="workspace-panel-kicker">Create my own</p><h1>Shape a voice that feels right.</h1><p>Choose the name and tone for a companion. Saving custom companions is coming later.</p><div className="workspace-form"><label htmlFor="companion-name">Name</label><input id="companion-name" value={draftName} onChange={(event) => setDraftName(event.target.value)} maxLength={100} placeholder="What would you call them?" /><label htmlFor="companion-nature">Nature</label><textarea id="companion-nature" value={draftNature} onChange={(event) => setDraftNature(event.target.value)} rows={3} placeholder="What should this companion be like?" /><label htmlFor="companion-style">Communication style</label><input id="companion-style" value={draftStyle} onChange={(event) => setDraftStyle(event.target.value)} placeholder="Warm, direct, playful…" /><button type="button" className="workspace-primary" disabled>Save companion</button><small>Custom companion creation needs a backend endpoint before it can be saved.</small></div></div>}
        {view === "settings" && <div className="workspace-panel"><p className="workspace-panel-kicker">Settings</p><h1>Make Vela yours.</h1><div className="workspace-setting-row"><div><h2>Appearance</h2><p>Choose how your workspace looks.</p></div><button type="button" className="workspace-secondary" onClick={changeTheme}>{theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}{theme === "dark" ? "Use light mode" : "Use dark mode"}</button></div><div className="workspace-setting-row"><div><h2>Notifications</h2><p>Updates about companions will appear in the bell menu when available.</p></div><span className="workspace-muted-tag">Coming later</span></div></div>}
        {view === "usage" && <div className="workspace-panel"><p className="workspace-panel-kicker">Usage and plans</p><h1>Room to keep talking.</h1><div className="workspace-plan-card"><span>Free plan</span><strong>10 minutes</strong><p>Included conversation time. Your live usage balance is not available yet.</p></div><button type="button" className="workspace-primary" disabled>Explore upgrade options</button><p className="workspace-panel-note">Plan and billing options will be available when the usage and subscription service is ready.</p></div>}
        {view === "account" && <div className="workspace-panel"><p className="workspace-panel-kicker">Account</p><h1>Your Vela account.</h1><div className="workspace-account-detail"><CircleUserRound size={31} /><div><span>Signed in as</span><strong>{account.data?.user?.email ?? (account.isPending ? "Loading account…" : "Your account")}</strong></div></div><button type="button" className="workspace-secondary" onClick={() => signOut({ callbackUrl: "/" })}>Log out</button></div>}
      </section>
    </div>
  </main>;
}
