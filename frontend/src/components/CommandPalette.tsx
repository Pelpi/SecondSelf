import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { CalendarClock, ClipboardList, Clock, Compass, CornerDownLeft, DoorOpen, Feather, FileUp, Flower2, FolderKanban, Gavel, Hash, Inbox, Landmark, Library, Lightbulb, MessagesSquare, Moon, Network, Plus, Ruler, Search, Settings, Star, Sun, Telescope, UsersRound, X } from "lucide-react";
import { MessageCircleQuestion } from "lucide-react";
import { allBuildings } from "../lib/towers";
import { useCastle } from "../lib/castle";
import { api, docUrl, type SearchHit } from "../lib/api";
import { label, t } from "../lib/i18n";
import { ROOMS } from "../lib/rooms";
import { useShell } from "../lib/shell";
import { useToast } from "../lib/toast";
import { TypeIcon } from "../lib/types";
import { dataChanged } from "../lib/useApi";
import { cn, formatDate, splitHighlights } from "../lib/utils";
import { Kbd, StatusBadge } from "./ui";

// Index snippets come from the raw Markdown: drop heading marks, checkboxes and bullets for reading.
const unmark = (t: string) => t
  .replace(/(^|\s)#{1,6}\s+/g, "$1")
  .replace(/(^|\s)[-*+]\s+\[[ xX]\]\s+/g, "$1")
  .replace(/(^|\s)[-*+]\s+(?=\S)/g, "$1")
  .replace(/\*\*|__/g, "");

export function Snippet({ text }: { text: string }) {
  return <>{splitHighlights(unmark(text)).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</>;
}

const RECENT_KEY = "ss-recent-searches";
export const recentSearches = (): string[] => {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]"); } catch { return []; }
};
export const rememberSearch = (q: string) => {
  const v = q.trim();
  if (v.length < 2) return;
  localStorage.setItem(RECENT_KEY, JSON.stringify([v, ...recentSearches().filter((x) => x !== v)].slice(0, 8)));
};

interface Item { key: string; group: string; icon: ReactNode; title: ReactNode; text: string; sub?: ReactNode; right?: ReactNode; run: () => void }

export function CommandPalette({ open, onClose, theme, toggleTheme }: { open: boolean; onClose: () => void; theme: string; toggleTheme: () => void }) {
  const castle = useCastle();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [tags, setTags] = useState<{ tag: string; n: number }[]>([]);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  const toast = useToast();
  const { openNew, openCapture } = useShell();

  useEffect(() => {
    if (open) { setQ(""); setHits([]); setTags([]); setSel(0); setRecent(recentSearches()); }
  }, [open]);

  useEffect(() => {
    if (!q.trim()) { setHits([]); setTags([]); setLoading(false); return; }
    setLoading(true);
    const h = setTimeout(async () => {
      try {
        const [r, s] = await Promise.all([api.search(q, { limit: 12 }), api.suggest(q)]);
        setHits(r); setTags(s.tags); setSel(0);
      } catch { setHits([]); } finally { setLoading(false); }
    }, 110);
    return () => clearTimeout(h);
  }, [q]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const go = (path: string) => { onClose(); nav(path); };
  const create = (preset: Parameters<typeof openNew>[0]) => { onClose(); openNew(preset); };

  const items = useMemo<Item[]>(() => {
    const ql = q.trim();
    const actions: Item[] = [
      { key: "new", group: "Crea", icon: <Plus className="size-4" />, text: "Nuovo documento", title: "Nuovo documento", right: "", run: () => create(ql ? { title: ql } : undefined) },
      { key: "new-idea", group: "Crea", icon: <Lightbulb className="size-4" />, text: "Nuova idea", title: "Nuova idea", run: () => create({ type: "idea", title: ql || undefined }) },
      { key: "new-project", group: "Crea", icon: <FolderKanban className="size-4" />, text: "Nuovo progetto", title: "Nuovo progetto", run: () => create({ type: "project", title: ql || undefined }) },
      { key: "new-decision", group: "Crea", icon: <Gavel className="size-4" />, text: "Nuova decisione", title: "Nuova decisione", run: () => create({ type: "decision", title: ql || undefined }) },
      { key: "capture", group: "Crea", icon: <Feather className="size-4" />, text: "Annota nell'Inbox", title: "Annota nell'Inbox", right: "Ctrl J", run: () => { onClose(); openCapture(); } },
      { key: "import", group: "Crea", icon: <FileUp className="size-4" />, text: "Importa file cartelle zip camera d'ingresso", title: "Importa nella Camera d'Ingresso", run: () => go("/import") },
      { key: "dash", group: "Vai a", icon: <DoorOpen className="size-4" />, text: "Castello home dashboard", title: "Il Castello", run: () => go("/") },
      { key: "callimaco", group: "Vai a", icon: <MessageCircleQuestion className="size-4" />, text: "Callimaco bibliotecario domanda chiedi", title: "Chiedi a Callimaco", run: () => go(ql ? `/assistant?q=${encodeURIComponent(ql)}` : "/assistant") },
      ...allBuildings().filter((t) => !castle || castle.structures.some((s) => s.slug === t.key && s.archive_status === "active")).map((t) => ({
        key: `tower-${t.key}`, group: "Vai a", text: `${t.name} torre edificio entra ${t.short} ${t.type ?? ""}`,
        icon: <t.icon className="size-4" style={{ color: t.hue }} />, title: t.name, run: () => go(`/castle/${encodeURIComponent(t.key)}`),
      })),
      { key: "workshop", group: "Vai a", icon: <Ruler className="size-4" />, text: "Laboratorio dell'Architetto costruisci nuova struttura edificio casa torre", title: "Il Laboratorio dell'Architetto", run: () => go("/workshop") },
      { key: "build", group: "Crea", icon: <Ruler className="size-4" />, text: "Costruisci nuova struttura edificio", title: "Costruisci una nuova struttura", run: () => go("/workshop?new=1") },
      { key: "inbox", group: "Vai a", icon: <Inbox className="size-4" />, text: "Inbox", title: "Inbox", run: () => go("/inbox") },
      { key: "lib", group: "Vai a", icon: <Library className="size-4" />, text: "Grande Archivio libreria", title: "Il Grande Archivio", run: () => go("/library") },
      { key: "proj", group: "Vai a", icon: <FolderKanban className="size-4" />, text: "Progetti laboratorio", title: "Progetti", run: () => go("/projects") },
      { key: "council", group: "Vai a", icon: <Landmark className="size-4" />, text: "Consiglio del giorno osservazioni scoperte", title: "Il Consiglio del Giorno", run: () => go("/council") },
      { key: "board", group: "Vai a", icon: <ClipboardList className="size-4" />, text: "Bacheca cortile avvisi scoperte proposte notifiche", title: "La Bacheca del Cortile", run: () => go("/board") },
      { key: "quests", group: "Vai a", icon: <Compass className="size-4" />, text: "Bacheca ricerche suggerimenti missioni quest", title: "La Bacheca delle Ricerche", run: () => go("/quests") },
      { key: "garden", group: "Vai a", icon: <Flower2 className="size-4" />, text: "Giardino della conoscenza aree piante crescita", title: "Il Giardino della Conoscenza", run: () => go("/garden") },
      { key: "observatory", group: "Vai a", icon: <Telescope className="size-4" />, text: "Osservatorio panoramica castello", title: "L'Osservatorio", run: () => go("/observatory") },
      { key: "chronicles", group: "Vai a", icon: <MessagesSquare className="size-4" />, text: "Sala delle cronache cronaca giornaliera settimanale mensile", title: "La Sala delle Cronache", run: () => go("/chronicles") },
      { key: "residents", group: "Vai a", icon: <UsersRound className="size-4" />, text: "Abitanti agenti archivista cartografo inventore cronista ricercatrice coda compiti", title: "Il Quartiere degli Abitanti", run: () => go("/residents") },
      { key: "graph", group: "Vai a", icon: <Network className="size-4" />, text: "Grafo della conoscenza mappa", title: "Il Grafo della Conoscenza", run: () => go("/graph") },
      { key: "time", group: "Vai a", icon: <CalendarClock className="size-4" />, text: "Cronologia timeline", title: "Cronologia", run: () => go("/timeline") },
      { key: "fav", group: "Vai a", icon: <Star className="size-4" />, text: "Preferiti", title: "Preferiti", run: () => go("/favorites") },
      ...ROOMS.filter((r) => r.key !== "archive" && r.key !== "workshop").map((r) => ({
        key: `room-${r.key}`, group: "Vai a", text: `${r.plain} ${r.name}`,
        icon: <span className="mx-[5px] block size-[7px] rounded-full" style={{ background: r.hue }} />,
        title: <span>{r.plain} <span className="text-subtle">{r.name}</span></span>, run: () => go(r.to),
      })),
      { key: "settings", group: "Vai a", icon: <Settings className="size-4" />, text: "Impostazioni", title: "Impostazioni", run: () => go("/settings") },
      { key: "theme", group: "Preferenze", icon: theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />, text: "Tema chiaro scuro", title: theme === "dark" ? "Passa al tema chiaro" : "Passa al tema scuro", run: () => { toggleTheme(); onClose(); } },
    ];
    if (!ql) {
      return [
        ...recent.map((r) => ({ key: `r:${r}`, group: "Ricerche recenti", icon: <Clock className="size-4" />, text: r, title: r, run: () => setQ(r) })),
        ...actions,
      ];
    }
    const low = ql.toLowerCase();
    const out: Item[] = hits.map((h) => ({
      key: h.path, group: "Documenti", text: h.title,
      icon: <TypeIcon type={h.type} size="sm" />,
      title: <span className="flex items-center gap-2"><span className="truncate font-medium">{h.title}</span><span className="text-[11px] text-subtle">{label.type(h.type)}</span><StatusBadge value={h.status} />{!!h.archived && <span className="text-[11px] text-subtle">archiviato</span>}</span>,
      sub: <Snippet text={h.snippet} />,
      right: <span className="font-mono text-[10.5px]">{formatDate(h.updated)}</span>,
      run: () => { rememberSearch(q); go(docUrl(h.id)); },
    }));
    for (const tg of tags) out.push({
      key: `t:${tg.tag}`, group: "Tag", icon: <Hash className="size-4" />, text: tg.tag, title: `#${tg.tag}`, right: `${tg.n}`,
      run: () => { rememberSearch(q); go(`/library?tag=${encodeURIComponent(tg.tag)}`); },
    });
    out.push({ key: "all", group: "Ricerca", icon: <Search className="size-4" />, text: ql, title: `Tutti i risultati per “${ql}”`, right: "Ctrl Invio",
      run: () => { rememberSearch(q); go(`/search?q=${encodeURIComponent(ql)}`); } });
    out.push({
      key: "quick-capture", group: "Crea", icon: <Feather className="size-4" />, text: ql,
      title: <span>Annota “<span className="font-medium">{ql.length > 60 ? `${ql.slice(0, 60)}…` : ql}</span>” nell'Inbox</span>,
      run: async () => {
        try {
          const d = await api.capture({ text: ql, kind: "note" });
          dataChanged(); onClose();
          toast({ tone: "ok", text: "Annotato nell'Inbox", action: { label: "Rivedi", run: () => nav(`/inbox?item=${encodeURIComponent(d.id)}`) } });
        } catch (e) { toast({ tone: "error", text: e instanceof Error ? e.message : String(e) }); }
      },
    });
    out.push(...actions.filter((a) => a.text.toLowerCase().includes(low) || (a.group === "Crea" && a.key.startsWith("new"))));
    return out;
  }, [q, hits, tags, recent, theme]); // eslint-disable-line react-hooks/exhaustive-deps

  let lastGroup = "";

  return (
    <AnimatePresence>
      {open && (
        <motion.div key="palette" className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 pt-[11vh] backdrop-blur-[3px]" onMouseDown={onClose}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
          <motion.div role="dialog" aria-modal="true" aria-label="Cerca e comandi"
            className="w-[700px] max-w-[94vw] overflow-hidden rounded-[10px] border border-line-strong bg-surface shadow-[0_40px_100px_-30px_rgb(0_0_0/0.6)]"
            onMouseDown={(e) => e.stopPropagation()}
            initial={{ opacity: 0, y: -10, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.99 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
            <div className="lamp flex items-center gap-3 border-b border-line px-5">
              <Search className="size-4 text-accent" />
              <input
                autoFocus value={q} onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") onClose();
                  else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, items.length - 1)); }
                  else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
                  else if (e.key === "Enter") {
                    e.preventDefault();
                    if ((e.ctrlKey || e.metaKey) && q.trim()) { rememberSearch(q); go(`/search?q=${encodeURIComponent(q.trim())}`); }
                    else items[sel]?.run();
                  }
                }}
                placeholder={t().common.searchPlaceholder} aria-label="Cerca documenti o comandi"
                role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={`pal-${sel}`}
                className="font-display h-14 flex-1 bg-transparent text-[22px] outline-none placeholder:text-subtle/80"
              />
              {loading && <span className="loading-line h-px w-10" />}
              {q && <button onClick={() => setQ("")} className="text-subtle hover:text-fg cursor-pointer" aria-label="Svuota"><X className="size-4" /></button>}
            </div>
            <div ref={listRef} id="palette-list" role="listbox" className="max-h-[56vh] overflow-y-auto py-1.5">
              {q && !loading && hits.length === 0 && <div className="font-read px-5 py-4 text-[14px] italic text-subtle">Nessun documento per “{q}”. Puoi annotarlo o crearlo qui sotto.</div>}
              {items.map((it, i) => {
                const header = it.group !== lastGroup ? it.group : null;
                lastGroup = it.group;
                return (
                  <div key={it.key}>
                    {header && <div className="font-display px-5 pt-3 pb-1 text-[14px] italic text-subtle">{header}</div>}
                    <motion.button
                      id={`pal-${i}`} data-idx={i} role="option" aria-selected={i === sel}
                      initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.018, duration: 0.2 }}
                      onMouseMove={() => sel !== i && setSel(i)} onClick={it.run}
                      className={cn("relative flex w-full items-start gap-3 px-5 py-2 text-left cursor-pointer", i === sel && "bg-elevated")}>
                      {i === sel && <span className="absolute inset-y-1.5 left-0 w-[2px] rounded-full bg-accent" />}
                      <span className="mt-0.5 shrink-0 text-subtle">{it.icon}</span>
                      <div className="min-w-0 flex-1 text-[13.5px]">
                        <div className="truncate">{it.title}</div>
                        {it.sub && <p className="mt-0.5 line-clamp-2 text-[12px] text-muted">{it.sub}</p>}
                      </div>
                      {it.right ? <span className="shrink-0 text-[11px] text-subtle">{it.right}</span> : i === sel ? <CornerDownLeft className="size-3.5 shrink-0 text-subtle" /> : null}
                    </motion.button>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-4 border-t border-line px-5 h-9 text-[11px] text-subtle">
              <span><Kbd>↑↓</Kbd> scegli</span><span><Kbd>Invio</Kbd> apri</span><span><Kbd>Ctrl Invio</Kbd> tutti i risultati</span><span className="ml-auto"><Kbd>Esc</Kbd> chiudi</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
