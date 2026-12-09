import { useCallback, useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import {
  AlertTriangle, Bot, CalendarClock, CheckCircle2, FileUp, FolderKanban, Inbox, LayoutDashboard, Library, Moon,
  Network, PanelLeftClose, PanelLeftOpen, Plus, RefreshCw, Search, Settings, Sparkles, Star, Sun, UserRound,
} from "lucide-react";
import { api, type Status } from "../lib/api";
import { t } from "../lib/i18n";
import { useShell } from "../lib/shell";
import { cn, relativeTime } from "../lib/utils";
import { useDataChanged } from "../lib/useApi";
import { Kbd } from "./ui";

type Key = keyof ReturnType<typeof t>["nav"];
const primary: { to: string; icon: typeof Inbox; key: Key; counter?: boolean }[] = [
  { to: "/", icon: LayoutDashboard, key: "dashboard" },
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

export function Sidebar({ theme, toggleTheme, collapsed, onToggle }: { theme: string; toggleTheme: () => void; collapsed: boolean; onToggle: () => void }) {
  const { openSearch, openNew } = useShell();
  const [status, setStatus] = useState<Status | null>(null);
  const [inbox, setInbox] = useState<number | null>(null);
  const [offline, setOffline] = useState(false);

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
    const iv = setInterval(refresh, 6000);
    return () => clearInterval(iv);
  }, [refresh]);
  useDataChanged(refresh);

  const problems = status ? status.conflicts.length + status.errors.length + status.duplicate_ids.length : 0;
  const link = (to: string, Icon: typeof Inbox, text: string, extra?: React.ReactNode) => (
    <NavLink key={to} to={to} end={to === "/"} title={collapsed ? text : undefined}
      className={({ isActive }) => cn(
        "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors",
        collapsed && "justify-center px-0",
        isActive ? "bg-elevated text-fg font-medium" : "text-muted hover:text-fg hover:bg-elevated/60",
      )}>
      <Icon className="size-4 shrink-0 opacity-80" />
      {!collapsed && <span className="flex-1 truncate">{text}</span>}
      {!collapsed && extra}
    </NavLink>
  );

  return (
    <aside className={cn("flex h-full shrink-0 flex-col border-r border-line bg-surface/60 transition-[width] duration-200", collapsed ? "w-14" : "w-60")}>
      <div className={cn("flex h-12 items-center gap-2", collapsed ? "justify-center" : "px-4")}>
        <svg viewBox="0 0 32 32" className="size-5 shrink-0"><circle cx="12" cy="16" r="9" fill="none" stroke="var(--accent)" strokeWidth="2.5" /><circle cx="20" cy="16" r="9" fill="none" stroke="var(--fg)" strokeWidth="2.5" /></svg>
        {!collapsed && <span className="flex-1 text-[13px] font-semibold tracking-[0.18em]">SECOND SELF</span>}
        {!collapsed && <button onClick={onToggle} className="rounded p-1 text-subtle hover:text-fg hover:bg-elevated cursor-pointer" title="Comprimi barra laterale"><PanelLeftClose className="size-4" /></button>}
      </div>

      <div className={cn("mb-3 flex gap-1.5", collapsed ? "flex-col items-center" : "mx-3")}>
        <button onClick={openSearch} title="Cerca (Ctrl K)" className={cn("flex h-8 items-center gap-2 rounded-md border border-line bg-surface text-[13px] text-subtle hover:border-line-strong transition-colors cursor-pointer", collapsed ? "w-8 justify-center" : "flex-1 px-2.5")}>
          <Search className="size-3.5" />
          {!collapsed && <><span className="flex-1 text-left">{t().common.search}</span><Kbd>Ctrl K</Kbd></>}
        </button>
        <button onClick={() => openNew()} title="Nuovo documento" className="flex size-8 items-center justify-center rounded-md border border-line bg-surface text-subtle hover:text-fg hover:border-line-strong cursor-pointer">
          <Plus className="size-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 space-y-px">
        {primary.map(({ to, icon, key, counter }) => link(to, icon, t().nav[key],
          counter && !!inbox && <span className="rounded bg-accent-soft px-1.5 text-[11px] text-accent tabular-nums">{inbox}</span>))}
        <div className="my-2 border-t border-line" />
        {secondary.map(({ to, icon, key, phase }) => link(to, icon, t().nav[key],
          phase && <span className="text-[10px] text-subtle">{t().common.phase3}</span>))}
      </nav>

      <div className="border-t border-line p-2 space-y-1.5">
        {!collapsed ? (
          <NavLink to="/settings" className="block rounded-md px-2 py-1.5 hover:bg-elevated/60 transition-colors" title="Stato di indicizzazione e sincronizzazione">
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
                <div className="mt-0.5 text-[11px] text-subtle truncate">{status.documents} file · {status.device_name} · {relativeTime(status.index.last_scan_at)}</div>
              </>
            ) : null}
          </NavLink>
        ) : (
          <NavLink to="/settings" className="flex h-7 items-center justify-center" title={offline ? "Backend non raggiungibile" : problems ? `${problems} da verificare` : "Indice aggiornato"}>
            {offline || problems ? <AlertTriangle className={cn("size-3.5", offline ? "text-danger" : "text-warn")} /> : <CheckCircle2 className="size-3.5 text-ok" />}
          </NavLink>
        )}
        <div className={cn("flex items-center", collapsed ? "flex-col gap-1" : "justify-between px-2")}>
          {!collapsed && <span className="text-[11px] text-subtle">AI: modalità locale</span>}
          <div className="flex items-center gap-0.5">
            <button onClick={toggleTheme} className="rounded p-1 text-subtle hover:text-fg hover:bg-elevated cursor-pointer" title="Tema chiaro/scuro">
              {theme === "dark" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
            </button>
            {collapsed && <button onClick={onToggle} className="rounded p-1 text-subtle hover:text-fg hover:bg-elevated cursor-pointer" title="Espandi barra laterale"><PanelLeftOpen className="size-3.5" /></button>}
          </div>
        </div>
      </div>
    </aside>
  );
}
