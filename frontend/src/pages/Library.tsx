import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { motion } from "motion/react";
import {
  Archive, BookCopy, Clock, FilePlus2, Folder, GanttChart, Hash, LayoutGrid, Library as LibraryIcon, List, Plus, Shapes, Sparkles, Star, X,
} from "lucide-react";
import { api, type Dashboard, type DocSummary, type LibraryPage } from "../lib/api";
import { label } from "../lib/i18n";
import { allBuildings, towerByKey } from "../lib/towers";
import { useCastle } from "../lib/castle";
import { ROOMS, roomByKey, roomOf } from "../lib/rooms";
import { useShell } from "../lib/shell";
import { TypeIcon, typeStyle } from "../lib/types";
import { useDataChanged } from "../lib/useApi";
import { cn } from "../lib/utils";
import { Spine, Volume } from "../components/Volume";
import { Button, DocRow, Empty, ErrorBox, Loading, PageHeader, Segmented, Select } from "../components/ui";

const PAGE = 60;
type View = "all" | "category" | "type" | "tags" | "modified" | "created" | "favorites" | "archived";
type Layout = "grid" | "list" | "collection" | "timeline";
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
const MONTH_FMT = new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric" });

function Chip({ active, onClick, children, count }: { active?: boolean; onClick: () => void; children: React.ReactNode; count?: number }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={cn(
      "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] transition-colors cursor-pointer",
      active ? "border-accent/50 bg-accent-soft text-fg" : "border-transparent text-muted hover:bg-elevated/60 hover:text-fg")}>
      {children}{count !== undefined && <span className="text-[11px] text-subtle tnum">{count}</span>}
    </button>
  );
}

function FacetTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="font-display mb-1.5 text-[17px] text-muted">{children}</h3>;
}

/** Fade the volumes in, a few at a time, so a shelf appears rather than pops. */
const Appear = ({ i, children, className }: { i: number; children: React.ReactNode; className?: string }) => (
  <motion.div className={className} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.45, delay: Math.min(i % PAGE, 14) * 0.03, ease: [0.22, 1, 0.36, 1] }}>{children}</motion.div>
);

function Shelf({ title, hue, count, to, docs }: { title: string; hue: string; count: number; to?: string; docs: DocSummary[] }) {
  return (
    <section className="mb-10">
      <div className="mb-3 flex items-baseline gap-3">
        <span className="h-3.5 w-[3px] rounded-full" style={{ background: hue }} />
        <h2 className="font-display text-[26px] leading-none">{title}</h2>
        <span className="text-[12px] text-subtle tnum">{count}</span>
        {to && <Link to={to} className="ml-auto text-[12px] text-subtle hover:text-accent">Apri la sala</Link>}
      </div>
      <div className="shelf-shadow relative flex items-end gap-1.5 overflow-x-auto border-b-[3px] border-line-strong px-2 pt-4" role="list">
        {docs.map((d) => <div role="listitem" key={d.path}><Spine doc={d} /></div>)}
      </div>
    </section>
  );
}

export function LibraryPageView({ fixedView }: { fixedView?: View }) {
  useCastle();                                  // the building filters follow the castle
  const [params, setParams] = useSearchParams();
  const { openNew } = useShell();
  const view = (fixedView ?? (params.get("view") as View) ?? "all") as View;
  const room = roomByKey(params.get("room"));
  const types = (params.get("type") ?? "").split(",").filter(Boolean);
  const tags = (params.get("tag") ?? "").split(",").filter(Boolean);
  const confidences = (params.get("confidence") ?? "").split(",").filter(Boolean);
  const category = params.get("category") ?? "";
  const towerKey = params.get("tower") ?? "";
  const tower = towerByKey(towerKey);
  const userSort = params.get("sort") ?? "updated";
  const [lay, setLay] = useState<Layout>(() => (localStorage.getItem("ss-library-layout") as Layout) ?? "grid");
  const [page, setPage] = useState<LibraryPage | null>(null);
  const [items, setItems] = useState<DocSummary[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [featured, setFeatured] = useState<Dashboard | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  const set = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace: true });
  };
  const toggleIn = (key: "type" | "tag" | "confidence", list: string[], v: string) =>
    set({ [key]: (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]).join(",") || null });

  const sort = view === "modified" ? "modified" : view === "created" ? "created" : userSort;
  const typeFilter = types.length ? types : room?.types ?? [];
  const query = {
    type: typeFilter.join(",") || undefined, tag: tags.join(",") || undefined, category: category || undefined,
    confidence: confidences.join(",") || undefined, tower: tower?.key,
    favorite: view === "favorites" || undefined, archived: view === "archived" ? ("only" as const) : undefined, sort,
  };
  const key = JSON.stringify(query);
  const overview = (view === "category" && !category) || (view === "type" && !types.length) || (view === "tags" && !tags.length);
  const activeFilters = types.length + tags.length + confidences.length + (category ? 1 : 0) + (tower ? 1 : 0);
  const showFeatured = !fixedView && !room && view === "all" && !activeFilters && (lay === "grid" || lay === "collection");

  const load = useCallback(async () => {
    try {
      const r = await api.library({ ...JSON.parse(key), limit: PAGE, offset: 0 });
      setPage(r); setItems(r.items); setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, [key]);
  useEffect(() => { setPage(null); load(); }, [load]);
  useEffect(() => { if (showFeatured && !featured) api.dashboard().then(setFeatured).catch(() => {}); }, [showFeatured, featured]);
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
    const io = new IntersectionObserver((e) => e[0].isIntersecting && more(), { rootMargin: "500px" });
    io.observe(el);
    return () => io.disconnect();
  }, [more]);

  // groups for the collection and timeline layouts
  const shelves = useMemo(() => {
    const by = new Map<string, DocSummary[]>();
    for (const d of items) {
      const k = room ? d.type ?? "note" : roomOf(d.type).key;
      by.set(k, [...(by.get(k) ?? []), d]);
    }
    return [...by.entries()];
  }, [items, room]);
  const months = useMemo(() => {
    const field = sort === "created" ? "created" : "updated";
    const by = new Map<string, DocSummary[]>();
    for (const d of items) {
      const v = (d[field] || d.created || "").slice(0, 7) || "senza data";
      by.set(v, [...(by.get(v) ?? []), d]);
    }
    return [...by.entries()];
  }, [items, sort]);

  const title = fixedView === "favorites" ? "I preferiti" : room ? room.name : tower ? `Archivio: ${tower.name}` : "Il Grande Archivio";
  const subtitle = fixedView === "favorites" ? "I volumi che tieni a portata di mano."
    : room ? room.holds : "L'intera collezione: ogni documento del castello, in un solo posto.";

  return (
    <div className="mx-auto max-w-[1440px] px-6 py-10 md:px-10">
      <PageHeader kicker={room ? <>Sala, {room.plain.toLowerCase()}</> : fixedView === "favorites" ? "Collezione" : "Il castello"} hue={room?.hue ?? "var(--room-archive)"}
        title={title}
        subtitle={<>{subtitle} {page && <span className="text-subtle">{page.counts.all} documenti in tutto, {page.counts.favorites} preferiti, {page.counts.archived} archiviati.</span>}</>}
        actions={<>
          <Segmented value={lay} onChange={(v) => { setLay(v); localStorage.setItem("ss-library-layout", v); }} options={[
            { value: "grid", label: <><LayoutGrid className="size-3.5" /><span className="hidden xl:inline">Griglia</span></>, title: "Griglia di volumi" },
            { value: "list", label: <><List className="size-3.5" /><span className="hidden xl:inline">Elenco</span></>, title: "Elenco compatto" },
            { value: "collection", label: <><BookCopy className="size-3.5" /><span className="hidden xl:inline">Collezione</span></>, title: "Collezione: scaffali per sala" },
            { value: "timeline", label: <><GanttChart className="size-3.5" /><span className="hidden xl:inline">Cronologia</span></>, title: "Cronologia per mese" },
          ]} />
          <Button variant="primary" onClick={() => openNew(room && room.types[0] ? { type: room.types[0] } : undefined)}><Plus className="size-3.5" /> Nuovo</Button>
        </>} />

      {!fixedView && (
        <div className="mb-6 flex flex-wrap items-center gap-1 border-b border-line pb-3">
          {VIEWS.map((v) => (
            <Chip key={v.key} active={view === v.key} onClick={() => set({ view: v.key === "all" ? null : v.key, type: null, tag: null, category: null, confidence: null })}
              count={v.key === "favorites" ? page?.counts.favorites : v.key === "archived" ? page?.counts.archived : undefined}>
              <v.icon className="size-3.5" /> {v.label}
            </Chip>
          ))}
        </div>
      )}

      {showFeatured && featured && (featured.favorites.length > 0 || featured.continue.length > 0) && (
        <section className="mb-12 grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          {featured.favorites.length > 0 && (
            <div className="min-w-0">
              <h2 className="font-display mb-3 text-[24px]">In evidenza</h2>
              <div className="grid gap-4 sm:grid-cols-2">{featured.favorites.slice(0, 2).map((d, i) => <Appear key={d.path} i={i}><Volume doc={d} /></Appear>)}</div>
            </div>
          )}
          {featured.continue.length > 0 && (
            <div className="min-w-0">
              <h2 className="font-display mb-3 text-[24px]">Riaperti di recente</h2>
              <div className="border-y border-line">{featured.continue.slice(0, 5).map((d) => <DocRow key={d.path} doc={d} compact />)}</div>
            </div>
          )}
        </section>
      )}

      {error && <ErrorBox message={error} />}
      {!page ? <Loading /> : (
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_230px]">
          <div className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <span className="font-display text-[19px] text-muted tnum">{overview ? "Scegli un gruppo" : `${page.total} ${page.total === 1 ? "risultato" : "risultati"}`}</span>
              {types.map((x) => <Chip key={x} active onClick={() => toggleIn("type", types, x)}><TypeIcon type={x} size="sm" /> {label.type(x)} <X className="size-3" /></Chip>)}
              {tags.map((x) => <Chip key={x} active onClick={() => toggleIn("tag", tags, x)}>#{x} <X className="size-3" /></Chip>)}
              {confidences.map((x) => <Chip key={x} active onClick={() => toggleIn("confidence", confidences, x)}>{label.confidence(x)} <X className="size-3" /></Chip>)}
              {category && <Chip active onClick={() => set({ category: null })}><Folder className="size-3" /> {category} <X className="size-3" /></Chip>}
              {tower && <Chip active onClick={() => set({ tower: null })}><span className="size-2 rounded-full" style={{ background: tower.hue }} /> {tower.name} <X className="size-3" /></Chip>}
              {room && <Chip active onClick={() => set({ room: null, type: null })}><span className="size-2 rounded-full" style={{ background: room.hue }} /> {room.plain} <X className="size-3" /></Chip>}
              {activeFilters > 1 && <button onClick={() => set({ type: null, tag: null, category: null, confidence: null, tower: null })} className="text-[12px] text-subtle hover:text-fg cursor-pointer">Rimuovi filtri</button>}
              {view !== "modified" && view !== "created" && (
                <Select className="ml-auto" value={userSort} onChange={(e) => set({ sort: e.target.value === "updated" ? null : e.target.value })} aria-label="Ordina per">
                  {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
              )}
            </div>

            {overview ? (
              <div className="grid gap-px overflow-hidden rounded-[6px] border border-line bg-line sm:grid-cols-2 xl:grid-cols-3">
                {view === "type" && page.facets.types.map((f) => (
                  <button key={f.key ?? "-"} onClick={() => f.key && set({ type: f.key })} className="group flex items-center gap-3 bg-surface p-4 text-left transition-colors hover:bg-elevated/50 cursor-pointer">
                    <TypeIcon type={f.key} size="lg" /><span className="flex-1"><span className="font-display block text-[21px] leading-tight">{label.type(f.key)}</span><span className="text-[11.5px] text-subtle">{roomOf(f.key).plain}</span></span>
                    <span className="font-display text-[24px] tnum" style={{ color: typeStyle(f.key).hue }}>{f.n}</span>
                  </button>
                ))}
                {view === "category" && page.facets.categories.map((f) => (
                  <button key={f.key ?? "-"} onClick={() => f.key && set({ category: f.key })} disabled={!f.key} className="flex items-center gap-3 bg-surface p-4 text-left transition-colors hover:bg-elevated/50 cursor-pointer disabled:cursor-default disabled:opacity-60">
                    <Folder className="size-4 text-subtle" /><span className="font-display flex-1 truncate text-[20px]">{f.key ?? "Senza categoria"}</span><span className="text-[13px] text-subtle tnum">{f.n}</span>
                  </button>
                ))}
                {view === "tags" && (page.facets.tags.length ? page.facets.tags.map((f) => (
                  <button key={f.key ?? "-"} onClick={() => f.key && set({ tag: f.key })} className="flex items-center gap-3 bg-surface p-4 text-left transition-colors hover:bg-elevated/50 cursor-pointer">
                    <span className="font-display text-[22px] text-accent">#</span><span className="flex-1 truncate text-[14px] font-medium">{f.key}</span><span className="text-[13px] text-subtle tnum">{f.n}</span>
                  </button>
                )) : <p className="bg-surface p-4 text-[13px] text-subtle">Nessun tag ancora. Aggiungili dal pannello di un documento.</p>)}
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-[6px] border border-dashed border-line-strong">
                <Empty icon={view === "favorites" || fixedView ? <Star className="size-6" /> : view === "archived" ? <Archive className="size-6" /> : <Sparkles className="size-6" />}
                  action={!activeFilters && view === "all" ? <Button onClick={() => openNew(room && room.types[0] ? { type: room.types[0] } : undefined)}><Plus className="size-3.5" /> {room ? "Aggiungi il primo volume" : "Crea il primo documento"}</Button> : undefined}>
                  {view === "favorites" || fixedView === "favorites" ? "Nessun preferito. Usa la stella in un documento per averlo sempre a portata di mano."
                    : view === "archived" ? "Nessun documento archiviato."
                    : activeFilters ? "Nessun documento corrisponde ai filtri."
                    : room ? "Questa sala è ancora vuota." : "L'archivio è vuoto."}
                </Empty>
              </div>
            ) : lay === "grid" ? (
              <div className="grid items-stretch gap-4 sm:grid-cols-2 2xl:grid-cols-3">
                {items.map((d, i) => <Appear key={d.path} i={i} className="flex [&>a]:flex-1"><Volume doc={d} /></Appear>)}
              </div>
            ) : lay === "list" ? (
              <div className="rounded-[6px] border border-line bg-surface">{items.map((d) => <DocRow key={d.path} doc={d} showSection dateField={sort === "created" ? "created" : "updated"} />)}</div>
            ) : lay === "collection" ? (
              <div>
                {shelves.map(([k, docs]) => {
                  const r = room ? null : ROOMS.find((x) => x.key === k);
                  return <Shelf key={k} title={r ? r.name : label.type(k)} hue={r ? r.hue : typeStyle(k).hue} count={docs.length} to={r && r.key !== "archive" ? r.to : undefined} docs={docs} />;
                })}
              </div>
            ) : (
              <div>
                {months.map(([mo, docs]) => (
                  <section key={mo} className="grid gap-x-8 border-t border-line py-5 md:grid-cols-[170px_minmax(0,1fr)]">
                    <h2 className="font-display mb-2 text-[24px] leading-tight first-letter:uppercase md:sticky md:top-16 md:self-start">
                      {mo === "senza data" ? mo : MONTH_FMT.format(new Date(`${mo}-01T00:00:00`))}
                      <span className="block font-sans text-[11.5px] text-subtle">{docs.length} {docs.length === 1 ? "documento" : "documenti"}, {sort === "created" ? "creati" : "modificati"}</span>
                    </h2>
                    <ol className="relative border-l border-line">
                      {docs.map((d) => (
                        <li key={d.path} className="relative">
                          <span className="absolute -left-[4px] top-[18px] size-[7px] rounded-full" style={{ background: roomOf(d.type).hue }} />
                          <div className="pl-2"><DocRow doc={d} dateField={sort === "created" ? "created" : "updated"} /></div>
                        </li>
                      ))}
                    </ol>
                  </section>
                ))}
              </div>
            )}
            {!overview && <div ref={sentinel} className="flex h-20 items-center justify-center">
              {loadingMore ? <div className="loading-line h-px w-32" /> : items.length < page.total ? <Button size="sm" onClick={more}>Carica altri {page.total - items.length}</Button> : items.length > 12 ? <span className="font-display text-[16px] italic text-subtle">Fine dello scaffale.</span> : null}
            </div>}
          </div>

          <aside className="space-y-6 text-[12px] lg:sticky lg:top-16 lg:max-h-[calc(100vh-5rem)] lg:self-start lg:overflow-y-auto" aria-label="Filtri">
            <section>
              <FacetTitle>Torri</FacetTitle>
              <div className="flex flex-col items-start">
                {allBuildings().map((t) => {
                  const n = page.facets.towers?.find((f) => f.key === t.key)?.n;
                  return (
                    <Chip key={t.key} active={tower?.key === t.key} onClick={() => set({ tower: tower?.key === t.key ? null : t.key })} count={n ?? 0}>
                      <span className="size-2 rounded-full" style={{ background: t.hue }} /><span className="text-left">{t.short}</span>
                    </Chip>
                  );
                })}
              </div>
            </section>
            {!fixedView && (
              <section>
                <FacetTitle>Sale</FacetTitle>
                <div className="flex flex-col items-start">
                  {ROOMS.filter((r) => r.key !== "archive").map((r) => (
                    <Chip key={r.key} active={room?.key === r.key} onClick={() => set({ room: room?.key === r.key ? null : r.key, type: null })}>
                      <span className="size-2 rounded-full" style={{ background: r.hue }} /><span className="text-left">{r.plain}</span>
                    </Chip>
                  ))}
                </div>
              </section>
            )}
            <section>
              <FacetTitle>Tipi</FacetTitle>
              <div className="flex flex-col items-start">
                {page.facets.types.map((f) => f.key && (
                  <Chip key={f.key} active={types.includes(f.key)} onClick={() => toggleIn("type", types, f.key!)} count={f.n}>
                    <TypeIcon type={f.key} size="sm" /><span className="text-left">{label.type(f.key)}</span>
                  </Chip>
                ))}
                {!page.facets.types.length && <span className="text-subtle">Nessuno</span>}
              </div>
            </section>
            <section>
              <FacetTitle>Certezza</FacetTitle>
              <div className="flex flex-col items-start">
                {(page.facets.confidences ?? []).map((f) => f.key && (
                  <Chip key={f.key} active={confidences.includes(f.key)} onClick={() => toggleIn("confidence", confidences, f.key!)} count={f.n}>
                    <span className="text-left">{label.confidence(f.key)}</span>
                  </Chip>
                ))}
              </div>
            </section>
            <section>
              <FacetTitle>Categorie</FacetTitle>
              <div className="flex flex-col items-start">
                {page.facets.categories.filter((f) => f.key).slice(0, 15).map((f) => (
                  <Chip key={f.key} active={category.toLowerCase() === f.key!.toLowerCase()} onClick={() => set({ category: category === f.key ? null : f.key })} count={f.n}>
                    <span className="max-w-40 truncate text-left">{f.key}</span>
                  </Chip>
                ))}
                {!page.facets.categories.some((f) => f.key) && <span className="text-subtle">Nessuna</span>}
              </div>
            </section>
            <section>
              <FacetTitle>Tag</FacetTitle>
              <div className="flex flex-wrap gap-0.5">
                {page.facets.tags.slice(0, 40).map((f) => f.key && (
                  <Chip key={f.key} active={tags.includes(f.key)} onClick={() => toggleIn("tag", tags, f.key!)} count={f.n}><span className="text-accent">#</span>{f.key}</Chip>
                ))}
                {!page.facets.tags.length && <span className="text-subtle">Nessuno</span>}
              </div>
              {tags.length > 1 && <p className="mt-1 text-[11px] text-subtle">Mostra i documenti con tutti i tag selezionati.</p>}
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
