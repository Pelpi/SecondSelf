import { useCallback, useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { motion } from "motion/react";
import {
  AlertTriangle, BookOpen, ClipboardList, Compass, Flower2, Landmark, MessagesSquare, Telescope, UsersRound, Ruler, Bot, Brain, Castle, ChevronRight, Cpu, Send, Wrench, CalendarClock, CheckCircle2, DoorOpen, Feather, Hammer, Inbox, Library, Lightbulb, Moon,
  Network, PanelLeftClose, PanelLeftOpen, RefreshCw, ScrollText, Search, Settings, Sparkles, Star, Sun, UserRound,
} from "lucide-react";
import { api, type Status } from "../lib/api";
import { t } from "../lib/i18n";
import { allBuildings } from "../lib/towers";
import { useCastle } from "../lib/castle";
import { CastleMark } from "./CastleMark";
import { cn, relativeTime } from "../lib/utils";
import { useDataChanged } from "../lib/useApi";
import { MODE_LABEL, type Mode } from "../lib/ai";
import { residents as residentsApi } from "../lib/residents";

type Key = keyof ReturnType<typeof t>["nav"];
type Dept = { to: string; icon: typeof Inbox; name: string; plain: string; hue?: string; counter?: boolean | "notice" | "quest" };

// The sections of the castle. Names are metaphors; the second line always says plainly what is inside.
const sections: Dept[] = [
  { to: "/library", icon: Library, name: "Il Grande Archivio", plain: "Tutti i documenti, con filtri" },
  { to: "/import", icon: DoorOpen, name: "La Camera d'Ingresso", plain: "Importa file, cartelle, archivi" },
  { to: "/assistant", icon: Bot, name: "Callimaco", plain: "Il bibliotecario: domande all'archivio" },
  { to: "/graph", icon: Network, name: "Il Grafo della Conoscenza", plain: "Collegamenti tra documenti" },
  { to: "/timeline", icon: CalendarClock, name: "La Linea del Tempo", plain: "La cronologia" },
  { to: "/projects", icon: Hammer, name: "Il Laboratorio", plain: "Progetti e idee in corso" },
  { to: "/workshop", icon: Ruler, name: "Il Laboratorio dell'Architetto", plain: "Costruisci e riordina gli edifici" },
];
// The inhabitants and the places where their work can be read. Everything comes from real data.
const living: Dept[] = [
  { to: "/council", icon: Landmark, name: "Il Consiglio del Giorno", plain: "Le osservazioni della giornata" },
  { to: "/board", icon: ClipboardList, name: "La Bacheca del Cortile", plain: "Scoperte e proposte da rivedere", counter: "notice" },
  { to: "/quests", icon: Compass, name: "La Bacheca delle Ricerche", plain: "Suggerimenti facoltativi", counter: "quest" },
  { to: "/garden", icon: Flower2, name: "Il Giardino della Conoscenza", plain: "Come crescono le aree" },
  { to: "/observatory", icon: Telescope, name: "L'Osservatorio", plain: "Il castello visto dall'alto" },
  { to: "/chronicles", icon: MessagesSquare, name: "La Sala delle Cronache", plain: "Cronache scritte dal Cronista" },
  { to: "/residents", icon: UsersRound, name: "Il Quartiere degli Abitanti", plain: "Agenti, coda dei compiti, registro" },
];
// The rooms that were already in the library: all still here, one click away.
const rooms: Dept[] = [
  { to: "/inbox", icon: Feather, name: "Lo Scriptorium", plain: "Inbox da catalogare", counter: true },
  { to: "/search", icon: Search, name: "Il Catalogo", plain: "Ricerca nell'indice" },
  { to: "/library?room=reading", icon: BookOpen, name: "Le Sale di Lettura", plain: "Conoscenze e riferimenti", hue: "var(--room-reading)" },
  { to: "/library?room=ideas", icon: Lightbulb, name: "La Camera delle Idee", plain: "Idee e ipotesi", hue: "var(--room-ideas)" },
  { to: "/library?room=personal", icon: UserRound, name: "L'Archivio Personale", plain: "Identità, esperienze, ricordi", hue: "var(--room-personal)" },
  { to: "/memory", icon: Brain, name: "Il Registro delle Memorie", plain: "Memorie da rivedere" },
  { to: "/bridge", icon: Send, name: "Il Banco dei Messaggeri", plain: "Contesto per altre AI" },
  { to: "/maintenance", icon: Wrench, name: "La Bottega del Restauro", plain: "Manutenzione e collegamenti" },
];
const tools: { to: string; icon: typeof Inbox; key: Key }[] = [
  { to: "/favorites", icon: Star, key: "favorites" },
  { to: "/identity", icon: ScrollText, key: "identity" },
  { to: "/onboarding", icon: Sparkles, key: "onboarding" },
  { to: "/ai", icon: Cpu, key: "ai" },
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
  const [mode, setMode] = useState<Mode | null>(null);
  const [board, setBoard] = useState<{ unread: number; quests: number } | null>(null);
  const loc = useLocation();
  const room = new URLSearchParams(loc.search).get("room");
  const castle = useCastle();           // loads the castle registry at start; re-renders when it changes
  const towers = castle ? allBuildings().filter((b) => castle.structures.some((s) => s.slug === b.key && s.archive_status === "active")) : allBuildings();
  const [roomsOpen, setRoomsOpen] = useState(() => localStorage.getItem("ss-rooms") !== "closed");
  useEffect(() => { localStorage.setItem("ss-rooms", roomsOpen ? "open" : "closed"); }, [roomsOpen]);

  const refresh = useCallback(async () => {
    try {
      const [s, d] = await Promise.all([api.status(), api.dashboard()]);
      setStatus(s); setInbox(d.metrics.inbox); setOffline(false);
      setMode((s.ai_mode as Mode) ?? null);
      residentsApi.unread().then(setBoard, () => setBoard(null));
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
  const isActive = (to: string) => {
    const [path, q] = to.split("?");
    if (q) return loc.pathname === path && room === new URLSearchParams(q).get("room");
    return path === "/" ? loc.pathname === "/" : path === "/library" ? loc.pathname === "/library" && !room : loc.pathname.startsWith(path);
  };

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

  const renderDept = (d: Dept) => {
    const active = isActive(d.to);
    return (
      <NavLink key={d.to} to={d.to} title={collapsed ? `${d.name}: ${d.plain}` : undefined} aria-current={active ? "page" : undefined}
        className={cn("relative flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 transition-colors",
          collapsed && "justify-center px-0",
          active ? "bg-elevated/70 text-fg" : "text-muted hover:text-fg hover:bg-elevated/40")}>
        {active && <Indicator />}
        <d.icon className="size-4 shrink-0" strokeWidth={1.6} style={{ color: d.hue ?? (active ? "var(--accent)" : undefined), opacity: active || d.hue ? 1 : 0.75 }} />
        {!collapsed && (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] leading-tight">{d.name}</span>
            <span className="block truncate text-[11px] leading-tight text-subtle">{d.plain}</span>
          </span>
        )}
        {!collapsed && d.counter === "notice" && !!board?.unread && <span className="rounded-full bg-accent-soft px-1.5 text-[11px] text-accent tnum" title="Avvisi non letti">{board.unread}</span>}
        {!collapsed && d.counter === "quest" && !!board?.quests && <span className="rounded-full bg-elevated px-1.5 text-[11px] text-muted tnum" title="Suggerimenti aperti">{board.quests}</span>}
        {!collapsed && d.counter === true && !!inbox && <span className="rounded-full bg-accent-soft px-1.5 text-[11px] text-accent tnum">{inbox}</span>}
      </NavLink>
    );
  };

  return (
    <aside className={cn("relative flex h-full shrink-0 flex-col border-r border-line bg-deep transition-[width] duration-300 ease-[var(--ease-library)]", collapsed ? "w-[60px]" : "w-[272px]")}
      aria-label="Navigazione principale">
      <div className={cn("flex h-16 items-center gap-2.5", collapsed ? "justify-center" : "pl-4 pr-2")}>
        <CastleMark className="size-7 shrink-0 text-accent" />
        {!collapsed && (
          <div className="min-w-0 flex-1 leading-none">
            <div className="font-display text-[23px]">Self Castle</div>
            <div className="font-display-italic mt-0.5 text-[13px] text-subtle">the knowledge castle</div>
          </div>
        )}
        {!collapsed && <button onClick={onToggle} className="rounded p-1.5 text-subtle hover:text-fg hover:bg-elevated cursor-pointer" title="Chiudi il menu (Esc)" aria-label="Chiudi il menu"><PanelLeftClose className="size-4" /></button>}
      </div>
      {!collapsed && <div className="cornice mx-4 mb-2" aria-hidden />}

      <nav className="flex-1 overflow-y-auto px-2 pb-2">
        {item("/", Castle, t().nav.dashboard, undefined, "La home: il castello e le sue torri")}

        {!collapsed ? <div className="font-display-italic px-2.5 pb-1 pt-4 text-[15px] text-subtle">{towers.length > 4 ? "Torri ed edifici" : "Le quattro torri"}</div> : <div className="my-2 border-t border-line" />}
        <div className="space-y-px">
          {towers.map((tw) => renderDept({ to: `/castle/${encodeURIComponent(tw.key)}`, icon: tw.icon, name: tw.name,
            plain: (tw.system === false ? tw.type ?? "Edificio" : tw.short) + (tw.private ? (tw.system === false ? ", privato" : ", privata") : ""), hue: tw.hue }))}
        </div>

        {!collapsed ? <div className="font-display-italic px-2.5 pb-1 pt-4 text-[15px] text-subtle">Il castello</div> : <div className="my-2 border-t border-line" />}
        <div className="space-y-px">{sections.map(renderDept)}</div>

        {!collapsed ? <div className="font-display-italic px-2.5 pb-1 pt-4 text-[15px] text-subtle">Gli abitanti</div> : <div className="my-2 border-t border-line" />}
        <div className="space-y-px">{living.map(renderDept)}</div>

        {!collapsed ? (
          <button onClick={() => setRoomsOpen((o) => !o)} aria-expanded={roomsOpen}
            className="font-display-italic flex w-full items-center gap-1 px-2.5 pb-1 pt-4 text-left text-[15px] text-subtle hover:text-fg cursor-pointer">
            <ChevronRight className={cn("size-3.5 transition-transform", roomsOpen && "rotate-90")} /> Le altre sale
            {!!inbox && !roomsOpen && <span className="ml-auto rounded-full bg-accent-soft px-1.5 font-sans text-[11px] not-italic text-accent tnum">{inbox}</span>}
          </button>
        ) : <div className="my-2 border-t border-line" />}
        {(roomsOpen || collapsed) && <div className="space-y-px">{rooms.map(renderDept)}</div>}

        {!collapsed ? <div className="font-display-italic px-2.5 pb-1 pt-4 text-[15px] text-subtle">Impostazioni</div> : <div className="my-2 border-t border-line" />}
        <div className="space-y-px">
          {tools.map(({ to, icon, key }) => item(to, icon, t().nav[key]))}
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
          {!collapsed && mode && <NavLink to="/ai" className="text-[11px] text-subtle hover:text-fg" title={mode === "local" ? "Nessun dato viene inviato a servizi esterni" : "Alcune operazioni possono inviare passaggi a un servizio esterno"}>AI: modalità {MODE_LABEL[mode].toLowerCase()}</NavLink>}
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
