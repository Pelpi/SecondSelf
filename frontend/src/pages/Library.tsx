import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Archive, Clock, FilePlus2, Folder, Hash, LayoutGrid, Library as LibraryIcon, List, Plus, Shapes, Sparkles, Star, X } from "lucide-react";
import { api, type DocSummary, type LibraryPage } from "../lib/api";
import { label } from "../lib/i18n";
import { useShell } from "../lib/shell";
import { TypeIcon } from "../lib/types";
import { useDataChanged } from "../lib/useApi";
import { cn } from "../lib/utils";
import { Button, Card, DocCard, DocRow, Empty, ErrorBox, Loading, PageHeader, Segmented, Select, Spinner } from "../components/ui";

const PAGE = 60;
type View = "all" | "category" | "type" | "tags" | "modified" | "created" | "favorites" | "archived";
const VIEWS: { key: View; label: string; icon: typeof Star }[] = [
  { key: "all", label: "Tutti", icon: LibraryIcon },
  { key: "category", label: "Per categoria", icon: Folder },
  { key: "type", label: "Per tipo", icon: Shapes },
  { key: "tags", label: "Per tag", icon: Hash },
  { key: "modified", label: "Modificati di recente", icon: Clock },
  { key: "created", label: "Creati di recente", icon: FilePlus2 },
  { key: "favorites", label: "Preferiti", icon: Star },
  { key: "archived", label: "Archiviati", icon: Archive },
];
const SORTS: [string, string][] = [["updated", "Ultima modifica"], ["created", "Data di creazione"], ["title", "Titolo (A–Z)"], ["type", "Tipo"]];

function Chip({ active, onClick, children, count }: { active?: boolean; onClick: () => void; children: React.ReactNode; count?: number }) {
  return (
    <button type="button" onClick={onClick} className={cn(
      "inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[12px] transition-colors cursor-pointer",
      active ? "border-line-strong bg-elevated text-fg" : "border-transparent text-muted hover:bg-elevated/60 hover:text-fg")}>
      {children}{count !== undefined && <span className="text-[11px] text-subtle tabular-nums">{count}</span>}
    </button>
  );
}

export function LibraryPageView({ fixedView }: { fixedView?: View }) {
  const [params, setParams] = useSearchParams();
  const { openNew } = useShell();
  const view = (fixedView ?? (params.get("view") as View) ?? "all") as View;
  const types = (params.get("type") ?? "").split(",").filter(Boolean);
  const tags = (params.get("tag") ?? "").split(",").filter(Boolean);
  const category = params.get("category") ?? "";
  const userSort = params.get("sort") ?? "updated";
  const layout = (localStorage.getItem("ss-library-layout") as "grid" | "list") ?? "grid";
  const [lay, setLay] = useState<"grid" | "list">(layout);
  const [page, setPage] = useState<LibraryPage | null>(null);
  const [items, setItems] = useState<DocSummary[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  const set = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace: true });
  };
  const toggleIn = (key: "type" | "tag", list: string[], v: string) =>
    set({ [key]: (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]).join(",") || null });

  const sort = view === "modified" ? "modified" : view === "created" ? "created" : userSort;
  const query = {
    type: types.join(",") || undefined, tag: tags.join(",") || undefined, category: category || undefined,
    favorite: view === "favorites" || undefined, archived: view === "archived" ? ("only" as const) : undefined, sort,
  };
  const key = JSON.stringify(query);
  // grouped views show an overview first, documents once a group is chosen
  const overview = (view === "category" && !category) || (view === "type" && !types.length) || (view === "tags" && !tags.length);

  const load = useCallback(async () => {
    try {
      const r = await api.library({ ...JSON.parse(key), limit: PAGE, offset: 0 });
      setPage(r); setItems(r.items); setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, [key]);
  useEffect(() => { setPage(null); load(); }, [load]);
  useDataChanged(load);

  const more = useCallback(async () => {
    if (!page || loadingMore || items.length >= page.total) return;
    setLoadingMore(true);
    try {
      const r = await api.library({ ...JSON.parse(key), limit: PAGE, offset: items.length });
      setItems((prev) => [...prev, ...r.items]);
    } finally { setLoadingMore(false); }
  }, [page, items.length, loadingMore, key]);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && more(), { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [more]);

  const title = fixedView === "favorites" ? "Preferiti" : "Libreria";
  const activeFilters = types.length + tags.length + (category ? 1 : 0);

  return (
    <div className="mx-auto max-w-[1400px] px-8 py-8 animate-in">
      <PageHeader title={title}
        subtitle={page ? `${page.counts.all} documenti · ${page.counts.favorites} preferiti · ${page.counts.archived} archiviati` : " "}
        actions={<>
          <Segmented value={lay} onChange={(v) => { setLay(v); localStorage.setItem("ss-library-layout", v); }} options={[
            { value: "grid", label: <LayoutGrid className="size-3.5" />, title: "Griglia" },
            { value: "list", label: <List className="size-3.5" />, title: "Elenco compatto" },
          ]} />
          <Button variant="primary" onClick={() => openNew()}><Plus className="size-3.5" /> Nuovo</Button>
        </>} />

      {!fixedView && (
        <div className="mb-5 flex flex-wrap gap-1 border-b border-line pb-3">
          {VIEWS.map((v) => (
            <Chip key={v.key} active={view === v.key} onClick={() => set({ view: v.key === "all" ? null : v.key, type: null, tag: null, category: null })}
              count={v.key === "favorites" ? page?.counts.favorites : v.key === "archived" ? page?.counts.archived : undefined}>
              <v.icon className="size-3.5" /> {v.label}
            </Chip>
          ))}
        </div>
      )}

      {error && <ErrorBox message={error} />}
      {!page ? <Loading /> : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_240px]">
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="text-[13px] text-muted tabular-nums">{overview ? "" : `${page.total} risultati`}</span>
              {types.map((x) => <Chip key={x} active onClick={() => toggleIn("type", types, x)}><TypeIcon type={x} size="sm" /> {label.type(x)} <X className="size-3" /></Chip>)}
              {tags.map((x) => <Chip key={x} active onClick={() => toggleIn("tag", tags, x)}>#{x} <X className="size-3" /></Chip>)}
              {category && <Chip active onClick={() => set({ category: null })}><Folder className="size-3" /> {category} <X className="size-3" /></Chip>}
              {activeFilters > 1 && <button onClick={() => set({ type: null, tag: null, category: null })} className="text-[12px] text-subtle hover:text-fg cursor-pointer">Rimuovi filtri</button>}
              {view !== "modified" && view !== "created" && (
                <Select className="ml-auto" value={userSort} onChange={(e) => set({ sort: e.target.value === "updated" ? null : e.target.value })} aria-label="Ordina per">
                  {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
              )}
            </div>

            {overview ? (
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {view === "type" && page.facets.types.map((f) => (
                  <button key={f.key ?? "-"} onClick={() => f.key && set({ type: f.key })} className="flex items-center gap-3 rounded-lg border border-line bg-surface p-3 text-left hover:border-line-strong cursor-pointer">
                    <TypeIcon type={f.key} size="lg" /><span className="flex-1 text-[13px] font-medium">{label.type(f.key)}</span><span className="text-[13px] text-subtle tabular-nums">{f.n}</span>
                  </button>
                ))}
                {view === "category" && page.facets.categories.map((f) => (
                  <button key={f.key ?? "-"} onClick={() => f.key && set({ category: f.key })} disabled={!f.key} className="flex items-center gap-3 rounded-lg border border-line bg-surface p-3 text-left hover:border-line-strong cursor-pointer disabled:cursor-default disabled:opacity-60">
                    <Folder className="size-4 text-subtle" /><span className="flex-1 truncate text-[13px] font-medium">{f.key ?? "Senza categoria"}</span><span className="text-[13px] text-subtle tabular-nums">{f.n}</span>
                  </button>
                ))}
                {view === "tags" && (page.facets.tags.length ? page.facets.tags.map((f) => (
                  <button key={f.key ?? "-"} onClick={() => f.key && set({ tag: f.key })} className="flex items-center gap-3 rounded-lg border border-line bg-surface p-3 text-left hover:border-line-strong cursor-pointer">
                    <Hash className="size-4 text-subtle" /><span className="flex-1 truncate text-[13px] font-medium">{f.key}</span><span className="text-[13px] text-subtle tabular-nums">{f.n}</span>
                  </button>
                )) : <p className="text-[13px] text-subtle">Nessun tag ancora. Aggiungili dal pannello di un documento.</p>)}
              </div>
            ) : items.length === 0 ? (
              <Card><Empty icon={view === "favorites" ? <Star className="size-6" /> : view === "archived" ? <Archive className="size-6" /> : <Sparkles className="size-6" />}
                action={view === "all" && !activeFilters ? <Button onClick={() => openNew()}><Plus className="size-3.5" /> Crea il primo documento</Button> : undefined}>
                {view === "favorites" ? "Nessun preferito. Usa la stella in un documento per averlo sempre a portata di mano."
                  : view === "archived" ? "Nessun documento archiviato."
                  : activeFilters ? "Nessun documento corrisponde ai filtri." : "La libreria è vuota."}
              </Empty></Card>
            ) : lay === "grid" ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{items.map((d) => <DocCard key={d.path} doc={d} />)}</div>
            ) : (
              <Card>{items.map((d) => <DocRow key={d.path} doc={d} showSection dateField={sort === "created" ? "created" : "updated"} />)}</Card>
            )}
            {!overview && <div ref={sentinel} className="flex h-16 items-center justify-center">
              {loadingMore ? <Spinner /> : items.length < page.total ? <Button size="sm" onClick={more}>Carica altri ({page.total - items.length})</Button> : null}
            </div>}
          </div>

          <aside className="space-y-5 text-[12px] lg:sticky lg:top-6 lg:self-start">
            <section>
              <h3 className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-subtle">Tipi</h3>
              <div className="flex flex-col">
                {page.facets.types.map((f) => f.key && (
                  <Chip key={f.key} active={types.includes(f.key)} onClick={() => toggleIn("type", types, f.key!)} count={f.n}>
                    <TypeIcon type={f.key} size="sm" /><span className="flex-1 text-left">{label.type(f.key)}</span>
                  </Chip>
                ))}
                {!page.facets.types.length && <span className="text-subtle">—</span>}
              </div>
            </section>
            <section>
              <h3 className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-subtle">Categorie</h3>
              <div className="flex flex-col">
                {page.facets.categories.filter((f) => f.key).slice(0, 15).map((f) => (
                  <Chip key={f.key} active={category.toLowerCase() === f.key!.toLowerCase()} onClick={() => set({ category: category === f.key ? null : f.key })} count={f.n}>
                    <span className="flex-1 truncate text-left">{f.key}</span>
                  </Chip>
                ))}
                {!page.facets.categories.some((f) => f.key) && <span className="text-subtle">—</span>}
              </div>
            </section>
            <section>
              <h3 className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-subtle">Tag</h3>
              <div className="flex flex-wrap gap-0.5">
                {page.facets.tags.slice(0, 40).map((f) => f.key && (
                  <Chip key={f.key} active={tags.includes(f.key)} onClick={() => toggleIn("tag", tags, f.key!)} count={f.n}>#{f.key}</Chip>
                ))}
                {!page.facets.tags.length && <span className="text-subtle">—</span>}
              </div>
              {tags.length > 1 && <p className="mt-1 text-[11px] text-subtle">Mostra i documenti con tutti i tag selezionati.</p>}
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
