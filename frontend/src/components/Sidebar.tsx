import { useCallback, useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { motion } from "motion/react";
import {
  AlertTriangle, Bot, CalendarClock, CheckCircle2, DoorOpen, FileUp, FolderKanban, Inbox, Library, Moon,
  Network, PanelLeftClose, PanelLeftOpen, RefreshCw, Settings, Sparkles, Star, Sun, UserRound,
} from "lucide-react";
import { api, type Status } from "../lib/api";
import { t } from "../lib/i18n";
import { ROOMS } from "../lib/rooms";
import { cn, relativeTime } from "../lib/utils";
import { useDataChanged } from "../lib/useApi";

type Key = keyof ReturnType<typeof t>["nav"];
const primary: { to: string; icon: typeof Inbox; key: Key; hint?: string; counter?: boolean }[] = [
  { to: "/", icon: DoorOpen, key: "dashboard", hint: "Dashboard: la panoramica della tua biblioteca" },
  { to: "/inbox", icon: Inbox, key: "inbox", counter: true },
  { to: "/library", icon: Library, key: "library" },
  { to: "/projects", icon: FolderKanban, key: "projects" },
  { to: "/graph", icon: Network, key: "graph" },
  { to: "/timeline", icon: CalendarClock, key: "timeline" },
  { to: "/favorites", icon: Star, key: "favorites" },
];
const secondary: { to: string; icon: typeof Inbox; key: Key; phase?: boolean }[] = [
  { to: "/identity", icon: UserRound, key: "identity" },
  { to: "/import", icon: FileUp, key: "import" },
  { to: "/onboarding", icon: Sparkles, key: "onboarding" },
  { to: "/assistant", icon: Bot, key: "assistant", phase: true },
  { to: "/settings", icon: Settings, key: "settings" },
];

/** The marker of the current section slides between items. */
function Indicator() {
  return <motion.span layoutId="nav-indicator" className="absolute inset-y-1.5 left-0 w-[2px] rounded-full bg-accent" transition={{ type: "spring", stiffness: 520, damping: 42 }} />;
}

export function Sidebar({ theme, toggleTheme, collapsed, onToggle }: { theme: string; toggleTheme: () => void; collapsed: boolean; onToggle: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [inbox, setInbox] = useState<number | null>(null);
  const [offline, setOffline] = useState(false);
  const loc = useLocation();
  const room = new URLSearchParams(loc.search).get("room");

  const refresh = useCallback(async () => {
    try {
      const [s, d] = await Promise.all([api.status(), api.dashboard()]);
      setStatus(s); setInbox(d.metrics.inbox); setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);
  useEffect(() => {
    refresh();
    const iv = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 6000);
    return () => clearInterval(iv);
  }, [refresh]);
  useDataChanged(refresh);

  const problems = status ? status.conflicts.length + status.errors.length + status.duplicate_ids.length : 0;
  const isActive = (to: string) =>
    to === "/" ? loc.pathname === "/" : to === "/library" ? loc.pathname === "/library" && !room : loc.pathname.startsWith(to);

  const item = (to: string, Icon: typeof Inbox, text: string, extra?: React.ReactNode, hint?: string) => {
    const active = isActive(to);
    return (
      <NavLink key={to} to={to} end={to === "/"} title={collapsed ? text : hint} aria-current={active ? "page" : undefined}
        className={cn(
          "relative flex h-8 items-center gap-2.5 rounded-[6px] px-2.5 text-[13px] transition-colors",
          collapsed && "justify-center px-0",
          active ? "bg-elevated/70 text-fg" : "text-muted hover:text-fg hover:bg-elevated/40",
        )}>
        {active && <Indicator />}
        <Icon className={cn("size-4 shrink-0", active ? "text-accent" : "opacity-75")} strokeWidth={1.75} />
        {!collapsed && <span className="flex-1 truncate">{text}</span>}
        {!collapsed && extra}
      </NavLink>
    );
  };

  return (
    <aside className={cn("relative flex h-full shrink-0 flex-col border-r border-line bg-deep/70 transition-[width] duration-300 ease-[var(--ease-library)]", collapsed ? "w-[60px]" : "w-[244px]")}
      aria-label="Navigazione principale">
      <div className={cn("flex h-14 items-center gap-2.5", collapsed ? "justify-center" : "pl-4 pr-2")}>
        <svg viewBox="0 0 32 32" className="size-6 shrink-0" aria-hidden><circle cx="12" cy="16" r="8.5" fill="none" stroke="var(--accent)" strokeWidth="2" /><circle cx="20" cy="16" r="8.5" fill="none" stroke="var(--fg)" strokeWidth="2" /></svg>
        {!collapsed && <span className="font-display flex-1 text-[22px] leading-none">Second Self</span>}
        {!collapsed && <button onClick={onToggle} className="rounded p-1.5 text-subtle hover:text-fg hover:bg-elevated cursor-pointer" title="Comprimi barra laterale (Ctrl \)" aria-label="Comprimi barra laterale"><PanelLeftClose className="size-4" /></button>}
      </div>

      <nav className="flex-1 overflow-y-auto px-2 pb-2">
        <div className="space-y-px">
          {primary.map(({ to, icon, key, counter, hint }) => item(to, icon, t().nav[key],
            counter && !!inbox && <span className="rounded-full bg-accent-soft px-1.5 text-[11px] text-accent tnum">{inbox}</span>, hint))}
        </div>

        {!collapsed ? (
          <div className="mt-5">
            <div className="font-display px-2.5 pb-1 text-[15px] italic text-subtle">Le sale</div>
            {ROOMS.filter((r) => r.key !== "archive" && r.key !== "workshop").map((r) => {
              const active = loc.pathname === "/library" && room === r.key;
              return (
                <NavLink key={r.key} to={r.to} title={r.holds}
                  className={cn("relative flex h-7 items-center gap-2.5 rounded-[6px] px-2.5 text-[12.5px] transition-colors", active ? "bg-elevated/70 text-fg" : "text-muted hover:text-fg hover:bg-elevated/40")}>
                  {active && <Indicator />}
                  <span className="size-[7px] shrink-0 rounded-full" style={{ background: r.hue }} />
                  <span className="truncate">{r.plain}</span>
                </NavLink>
              );
            })}
          </div>
        ) : <div className="my-3 border-t border-line" />}

        <div className={cn("space-y-px", !collapsed && "mt-5")}>
          {!collapsed && <div className="font-display px-2.5 pb-1 text-[15px] italic text-subtle">Strumenti</div>}
          {secondary.map(({ to, icon, key, phase }) => item(to, icon, t().nav[key],
            phase && <span className="text-[10px] text-subtle">{t().common.phase3}</span>))}
        </div>
      </nav>

      <div className="border-t border-line p-2 space-y-1">
        {!collapsed ? (
          <NavLink to="/settings" className="block rounded-[6px] px-2 py-1.5 hover:bg-elevated/50 transition-colors" title="Stato di indicizzazione e sincronizzazione">
            {offline ? (
              <div className="flex items-center gap-2 text-[12px] text-danger"><AlertTriangle className="size-3.5" /> Backend non raggiungibile</div>
            ) : status ? (
              <>
                <div className="flex items-center gap-2 text-[12px]">
                  {problems > 0 ? <AlertTriangle className="size-3.5 text-warn" />
                    : status.index.state === "indexing" ? <RefreshCw className="size-3.5 animate-spin text-subtle" />
                    : <CheckCircle2 className="size-3.5 text-ok" />}
                  <span className={problems ? "text-warn" : "text-muted"}>{problems > 0 ? `${problems} da verificare` : "Indice aggiornato"}</span>
                </div>
                <div className="mt-0.5 truncate text-[11px] text-subtle">{status.documents} file, {status.device_name}, {relativeTime(status.index.last_scan_at)}</div>
              </>
            ) : <div className="loading-line h-px w-24" />}
          </NavLink>
        ) : (
          <NavLink to="/settings" className="flex h-7 items-center justify-center" title={offline ? "Backend non raggiungibile" : problems ? `${problems} da verificare` : "Indice aggiornato"}>
            {offline || problems ? <AlertTriangle className={cn("size-3.5", offline ? "text-danger" : "text-warn")} /> : <CheckCircle2 className="size-3.5 text-ok" />}
          </NavLink>
        )}
        <div className={cn("flex items-center", collapsed ? "flex-col gap-1" : "justify-between px-2")}>
          {!collapsed && <span className="text-[11px] text-subtle" title="Nessun dato viene inviato a servizi esterni">AI: modalità locale</span>}
          <div className={cn("flex items-center gap-0.5", collapsed && "flex-col")}>
            <button onClick={toggleTheme} className="rounded p-1.5 text-subtle hover:text-fg hover:bg-elevated cursor-pointer" title={theme === "dark" ? "Tema chiaro" : "Tema scuro"} aria-label="Cambia tema">
              {theme === "dark" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
            </button>
            {collapsed && <button onClick={onToggle} className="rounded p-1.5 text-subtle hover:text-fg hover:bg-elevated cursor-pointer" title="Espandi barra laterale (Ctrl \)" aria-label="Espandi barra laterale"><PanelLeftOpen className="size-3.5" /></button>}
          </div>
        </div>
      </div>
    </aside>
  );
}
