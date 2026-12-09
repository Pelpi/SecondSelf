import { useCallback, useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import {
  Bot, BookOpen, CalendarClock, FolderKanban, Inbox, LayoutDashboard, Lightbulb, Moon, Network,
  Search, Settings, Sun, UserRound, Users, AlertTriangle, CheckCircle2, RefreshCw,
} from "lucide-react";
import { api, type Status } from "../lib/api";
import { t } from "../lib/i18n";
import { cn, relativeTime } from "../lib/utils";
import { useDataChanged } from "../lib/useApi";
import { Kbd } from "./ui";

const items = [
  { to: "/", icon: LayoutDashboard, key: "dashboard" },
  { to: "/identity", icon: UserRound, key: "identity" },
  { to: "/knowledge", icon: BookOpen, key: "knowledge" },
  { to: "/projects", icon: FolderKanban, key: "projects" },
  { to: "/ideas", icon: Lightbulb, key: "ideas" },
  { to: "/timeline", icon: CalendarClock, key: "timeline" },
  { to: "/relationships", icon: Users, key: "relationships" },
  { to: "/graph", icon: Network, key: "graph", phase: 3 },
  { to: "/inbox", icon: Inbox, key: "inbox", counter: true },
  { to: "/assistant", icon: Bot, key: "assistant", phase: 3 },
  { to: "/settings", icon: Settings, key: "settings" },
] as const;

export function Sidebar({ onSearch, theme, toggleTheme }: { onSearch: () => void; theme: string; toggleTheme: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [inbox, setInbox] = useState<number | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [s, d] = await Promise.all([api.status(), api.list({ section: "12_INBOX", status: "unprocessed", limit: 500 })]);
      setStatus(s); setInbox(d.length); setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);
  useEffect(() => {
    refresh();
    const iv = setInterval(refresh, 5000);
    return () => clearInterval(iv);
  }, [refresh]);
  useDataChanged(refresh);

  const problems = status ? status.conflicts.length + status.errors.length + status.duplicate_ids.length : 0;

  return (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r border-line bg-surface/60">
      <div className="flex h-12 items-center gap-2 px-4">
        <svg viewBox="0 0 32 32" className="size-5"><circle cx="12" cy="16" r="9" fill="none" stroke="var(--accent)" strokeWidth="2.5" /><circle cx="20" cy="16" r="9" fill="none" stroke="var(--fg)" strokeWidth="2.5" /></svg>
        <span className="text-[13px] font-semibold tracking-[0.18em]">SECOND SELF</span>
      </div>

      <button onClick={onSearch} className="mx-3 mb-3 flex h-8 items-center gap-2 rounded-md border border-line bg-surface px-2.5 text-[13px] text-subtle hover:border-line-strong transition-colors cursor-pointer">
        <Search className="size-3.5" />
        <span className="flex-1 text-left">{t().common.search}</span>
        <Kbd>Ctrl K</Kbd>
      </button>

      <nav className="flex-1 overflow-y-auto px-2 space-y-px">
        {items.map(({ to, icon: Icon, key, ...rest }) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            className={({ isActive }) => cn(
              "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors",
              isActive ? "bg-elevated text-fg font-medium" : "text-muted hover:text-fg hover:bg-elevated/60",
            )}
          >
            <Icon className="size-4 shrink-0 opacity-80" />
            <span className="flex-1 truncate">{t().nav[key]}</span>
            {"phase" in rest && <span className="text-[10px] text-subtle">{t().common.phase3}</span>}
            {"counter" in rest && !!inbox && <span className="rounded bg-accent-soft px-1.5 text-[11px] text-accent tabular-nums">{inbox}</span>}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-line p-3 space-y-2">
        <NavLink to="/settings" className="block rounded-md px-2 py-1.5 hover:bg-elevated/60 transition-colors" title="Stato di indicizzazione e sincronizzazione">
          {offline ? (
            <div className="flex items-center gap-2 text-[12px] text-danger"><AlertTriangle className="size-3.5" /> Backend non raggiungibile</div>
          ) : status ? (
            <>
              <div className="flex items-center gap-2 text-[12px]">
                {problems > 0 ? <AlertTriangle className="size-3.5 text-warn" />
                  : status.index.state === "indexing" ? <RefreshCw className="size-3.5 animate-spin text-subtle" />
                  : <CheckCircle2 className="size-3.5 text-ok" />}
                <span className={problems ? "text-warn" : "text-muted"}>
                  {problems > 0 ? `${problems} da verificare` : "Indice aggiornato"}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-subtle truncate">
                {status.documents} file · {status.device_name} · {relativeTime(status.index.last_scan_at)}
              </div>
            </>
          ) : null}
        </NavLink>
        <div className="flex items-center justify-between px-2">
          <span className="text-[11px] text-subtle">AI: modalità locale</span>
          <button onClick={toggleTheme} className="rounded p-1 text-subtle hover:text-fg hover:bg-elevated cursor-pointer" title="Tema chiaro/scuro">
            {theme === "dark" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
          </button>
        </div>
      </div>
    </aside>
  );
}
