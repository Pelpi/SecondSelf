import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight, Clock, FileUp, FolderKanban, Hash, Inbox, LayoutDashboard, Library, Network, Plus, Search, Star, X,
} from "lucide-react";
import { api, docUrl, type SearchHit } from "../lib/api";
import { label, t } from "../lib/i18n";
import { useShell } from "../lib/shell";
import { TypeIcon } from "../lib/types";
import { cn, formatDate, splitHighlights } from "../lib/utils";
import { Kbd, Spinner, StatusBadge } from "./ui";

export function Snippet({ text }: { text: string }) {
  return <>{splitHighlights(text).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</>;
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

interface Item { key: string; group: string; icon: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; run: () => void }

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [tags, setTags] = useState<{ tag: string; n: number }[]>([]);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const nav = useNavigate();
  const { openNew } = useShell();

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

  const go = (path: string) => { onClose(); nav(path); };

  const items = useMemo<Item[]>(() => {
    const actions: Item[] = [
      { key: "new", group: "Azioni", icon: <Plus className="size-4" />, title: "Nuovo documento", run: () => { onClose(); openNew(); } },
      { key: "capture", group: "Azioni", icon: <Inbox className="size-4" />, title: "Cattura nell'Inbox", run: () => go("/inbox?capture=1") },
      { key: "import", group: "Azioni", icon: <FileUp className="size-4" />, title: "Importa file", run: () => go("/import") },
      { key: "dash", group: "Vai a", icon: <LayoutDashboard className="size-4" />, title: "Dashboard", run: () => go("/") },
      { key: "lib", group: "Vai a", icon: <Library className="size-4" />, title: "Libreria", run: () => go("/library") },
      { key: "proj", group: "Vai a", icon: <FolderKanban className="size-4" />, title: "Progetti", run: () => go("/projects") },
      { key: "graph", group: "Vai a", icon: <Network className="size-4" />, title: "Grafo", run: () => go("/graph") },
      { key: "fav", group: "Vai a", icon: <Star className="size-4" />, title: "Preferiti", run: () => go("/favorites") },
    ];
    const ql = q.trim().toLowerCase();
    if (!ql) {
      return [
        ...recent.map((r) => ({ key: `r:${r}`, group: "Ricerche recenti", icon: <Clock className="size-4" />, title: r, run: () => setQ(r) })),
        ...actions,
      ];
    }
    const out: Item[] = hits.map((h) => ({
      key: h.path, group: "Documenti",
      icon: <TypeIcon type={h.type} size="sm" />,
      title: <span className="flex items-center gap-2"><span className="truncate font-medium">{h.title}</span><span className="text-[11px] text-subtle">{label.type(h.type)}</span><StatusBadge value={h.status} />{!!h.archived && <span className="text-[11px] text-subtle">archiviato</span>}</span>,
      sub: <Snippet text={h.snippet} />,
      right: formatDate(h.updated),
      run: () => { rememberSearch(q); go(docUrl(h.id)); },
    }));
    for (const tg of tags) out.push({
      key: `t:${tg.tag}`, group: "Tag", icon: <Hash className="size-4" />, title: `#${tg.tag}`, right: `${tg.n}`,
      run: () => { rememberSearch(q); go(`/library?tag=${encodeURIComponent(tg.tag)}`); },
    });
    out.push({ key: "all", group: "Ricerca", icon: <Search className="size-4" />, title: `Tutti i risultati per “${q}”`, right: "Ctrl Invio",
      run: () => { rememberSearch(q); go(`/search?q=${encodeURIComponent(q)}`); } });
    out.push(...actions.filter((a) => String(a.title).toLowerCase().includes(ql)));
    return out;
  }, [q, hits, tags, recent]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;
  let lastGroup = "";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-[12vh] backdrop-blur-[2px]" onMouseDown={onClose}>
      <div className="animate-in w-[680px] max-w-[94vw] overflow-hidden rounded-xl border border-line-strong bg-surface shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line px-4">
          <Search className="size-4 text-subtle" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, items.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
              else if (e.key === "Enter") {
                e.preventDefault();
                if ((e.ctrlKey || e.metaKey) && q.trim()) { rememberSearch(q); go(`/search?q=${encodeURIComponent(q)}`); }
                else items[sel]?.run();
              }
            }}
            placeholder={t().common.searchPlaceholder}
            aria-label="Cerca"
            className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-subtle"
          />
          {loading && <Spinner />}
          {q && <button onClick={() => setQ("")} className="text-subtle hover:text-fg cursor-pointer" aria-label="Svuota"><X className="size-4" /></button>}
        </div>
        <div className="max-h-[58vh] overflow-y-auto py-1">
          {q && !loading && hits.length === 0 && <div className="px-4 py-6 text-center text-[13px] text-subtle">Nessun documento per “{q}”.</div>}
          {items.map((it, i) => {
            const header = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            return (
              <div key={it.key}>
                {header && <div className="px-4 pt-2.5 pb-1 text-[10px] font-medium uppercase tracking-wider text-subtle">{header}</div>}
                <button
                  onMouseEnter={() => setSel(i)}
                  onClick={it.run}
                  className={cn("flex w-full items-start gap-3 px-4 py-2 text-left cursor-pointer", i === sel && "bg-elevated")}
                >
                  <span className="mt-0.5 shrink-0 text-subtle">{it.icon}</span>
                  <div className="min-w-0 flex-1 text-[13px]">
                    <div className="truncate">{it.title}</div>
                    {it.sub && <p className="mt-0.5 line-clamp-2 text-[12px] text-muted">{it.sub}</p>}
                  </div>
                  {it.right ? <span className="shrink-0 text-[11px] text-subtle">{it.right}</span> : i === sel ? <ArrowRight className="size-3.5 shrink-0 text-subtle" /> : null}
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-3 border-t border-line px-4 h-9 text-[11px] text-subtle">
          <span><Kbd>↑↓</Kbd> naviga</span><span><Kbd>Invio</Kbd> apri</span><span><Kbd>Ctrl Invio</Kbd> tutti i risultati</span><span><Kbd>Esc</Kbd> chiudi</span>
        </div>
      </div>
    </div>
  );
}
