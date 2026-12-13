import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Bell, ChevronRight, Feather, Menu, Plus, Search } from "lucide-react";
import { CastleMark } from "./CastleMark";
import { t } from "../lib/i18n";
import { roomByKey } from "../lib/rooms";
import { useShell, type Crumb } from "../lib/shell";
import { Kbd } from "./ui";
import { residents } from "../lib/residents";
import { useDataChanged } from "../lib/useApi";

const BASE: Record<string, string> = {
  "/inbox": t().nav.inbox, "/library": t().nav.library, "/favorites": t().nav.favorites, "/projects": t().nav.projects,
  "/graph": t().nav.graph, "/timeline": t().nav.timeline, "/identity": t().nav.identity, "/import": t().nav.import,
  "/onboarding": t().nav.onboarding, "/assistant": t().nav.assistant, "/settings": t().nav.settings, "/search": "Il Catalogo",
  "/council": "Il Consiglio del Giorno", "/board": "La Bacheca del Cortile", "/quests": "La Bacheca delle Ricerche",
  "/garden": "Il Giardino della Conoscenza", "/observatory": "L'Osservatorio", "/chronicles": "La Sala delle Cronache",
  "/residents": "Il Quartiere degli Abitanti", "/workshop": "Il Laboratorio dell'Architetto",
};

function routeCrumbs(path: string, search: string): Crumb[] {
  const room = roomByKey(new URLSearchParams(search).get("room"));
  if (path === "/library" && room) return [{ label: t().nav.library, to: "/library" }, { label: room.name }];
  if (path.startsWith("/residents/")) return [{ label: BASE["/residents"], to: "/residents" }, { label: "Abitante" }];
  const name = BASE[path];
  return name ? [{ label: name }] : [];
}

/** New notices on the courtyard board: a quiet count, never a pop-up. */
function BoardBell() {
  const [n, setN] = useState(0);
  const load = () => { if (document.visibilityState === "visible") residents.unread().then((r) => setN(r.unread), () => undefined); };
  useEffect(() => { load(); const iv = setInterval(load, 30000); return () => clearInterval(iv); }, []);
  useDataChanged(load);
  return (
    <Link to="/board" title={n ? `${n} avvisi nuovi sulla Bacheca` : "La Bacheca del Cortile"} aria-label={n ? `${n} avvisi nuovi sulla Bacheca` : "Bacheca del Cortile"}
      className="relative flex size-8 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-elevated hover:text-fg">
      <Bell className="size-3.5" />
      {n > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] leading-4 text-bg tnum">{n > 99 ? "99+" : n}</span>}
    </Link>
  );
}

/** Always-present bar: where you are, and the three actions available everywhere. */
export function TopBar({ crumbs }: { crumbs: Crumb[] | null }) {
  const loc = useLocation();
  const { openSearch, openCapture, openNew, menuOpen, toggleMenu } = useShell();
  const trail: Crumb[] = [{ label: t().nav.dashboard, to: "/" }, ...(crumbs ?? routeCrumbs(loc.pathname, loc.search))];
  const home = loc.pathname === "/";
  return (
    <header className={home
      ? "absolute inset-x-0 top-0 z-30 flex h-14 items-center gap-3 px-5 md:px-8"
      : "sticky top-0 z-30 flex h-12 items-center gap-3 border-b border-line/70 bg-bg/80 px-5 backdrop-blur-md md:px-8"}>
      <button onClick={toggleMenu} aria-expanded={menuOpen} aria-controls="menu" title="Menu (Ctrl \)" aria-label="Apri il menu"
        className="flex h-9 items-center gap-2 rounded-full border border-line bg-surface/80 pl-2 pr-3.5 text-[13px] shadow-[0_1px_2px_rgba(57,53,47,0.08)] backdrop-blur transition-colors hover:border-line-strong cursor-pointer">
        <Menu className="size-4" /><CastleMark className="size-5 text-accent" /><span className="font-display text-[17px] leading-none">Self Castle</span>
      </button>
      <nav aria-label="Percorso" className="min-w-0 flex-1">
        {!home && (
          <ol className="flex min-w-0 items-center gap-1 text-[12.5px] text-subtle">
            {trail.map((c, i) => (
              <li key={i} className="flex min-w-0 items-center gap-1">
                {i > 0 && <ChevronRight className="size-3 shrink-0 opacity-60" />}
                {c.to && i < trail.length - 1
                  ? <Link to={c.to} className="truncate hover:text-fg transition-colors">{c.label}</Link>
                  : <span className={i === trail.length - 1 ? "truncate text-fg" : "truncate"} aria-current={i === trail.length - 1 ? "page" : undefined}>{c.label}</span>}
              </li>
            ))}
          </ol>
        )}
      </nav>
      <button onClick={openSearch} className="flex h-8 items-center gap-2 rounded-[6px] border border-line bg-surface/70 px-2.5 text-[12.5px] text-subtle transition-colors hover:border-line-strong hover:text-fg cursor-pointer md:w-72 whitespace-nowrap" title="Cerca e comandi (Ctrl K)">
        <Search className="size-3.5" /><span className="hidden flex-1 truncate text-left md:inline">Cerca o esegui un comando</span><Kbd>Ctrl K</Kbd>
      </button>
      <BoardBell />
      <button onClick={openCapture} className="flex h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-[12.5px] text-muted transition-colors hover:bg-elevated hover:text-fg cursor-pointer" title="Annota un pensiero nell'Inbox (Ctrl J)">
        <Feather className="size-3.5" /><span className="hidden lg:inline">Annota</span>
      </button>
      <button onClick={() => openNew()} className="flex h-8 items-center gap-1.5 rounded-[6px] bg-accent px-2.5 text-[12.5px] font-medium text-bg transition-[filter,transform] hover:brightness-110 active:scale-[0.97] cursor-pointer" title="Nuovo documento">
        <Plus className="size-3.5" /><span className="hidden sm:inline">Nuovo</span>
      </button>
    </header>
  );
}
