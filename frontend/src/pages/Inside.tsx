// INSIDE A BUILDING: /castle/:slug?room=&shelf=&doc=
// The building's floors, rooms and shelves, computed by the backend from the real documents.
// Two ways to move, always both available: the 3D room (orbit, or exploration with WASD) and the
// assisted panel (floors → rooms → shelves). Every section also has a plain list view, and the
// whole page works without WebGL (list only). Selecting an object opens its card; the document
// opens in the normal viewer. Moving a document to another room or building only changes its
// `room` / `tower` field (a logged, reversible edit): no file is copied or moved.
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft, Bot, BookOpenText, Box, ChevronLeft, ChevronRight, Compass, DoorOpen, ExternalLink, Footprints, Hammer,
  Layers, List, Lock, PanelLeftClose, PanelLeftOpen, Search, X,
} from "lucide-react";
import { api, docUrl } from "../lib/api";
import {
  castleApi, castleChanged, OBJECT_LABEL, placeUrl, SHELF_ORIGIN, useCastle,
  type LayoutRoom, type RoomData, type ShelfItem, type StructureLayout,
} from "../lib/castle";
import { label } from "../lib/i18n";
import { useCrumbs, useShell } from "../lib/shell";
import { useToast } from "../lib/toast";
import { allBuildings, BUILDING_ICONS, towerByKey } from "../lib/towers";
import { TypeIcon } from "../lib/types";
import { useApi, useDataChanged } from "../lib/useApi";
import { hasWebGL } from "../lib/webgl";
import { cn, formatDate } from "../lib/utils";
import { Badge, Button, Empty, ErrorBox, Loading, Segmented, Select, Tag } from "../components/ui";
import type { Passage } from "../three/Interior3D";

const Interior3D = lazy(() => import("../three/Interior3D"));
const PER_SHELF = 40;

export function InsidePage() {
  const { slug = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const { openSearch } = useShell();
  useCastle();
  const webgl = useMemo(() => hasWebGL(), []);
  const [view, setView] = useState<"3d" | "list">(() => (!webgl || localStorage.getItem("ss-inside-view") === "list") ? "list" : "3d");
  useEffect(() => { localStorage.setItem("ss-inside-view", view); }, [view]);
  const [explore, setExplore] = useState(false);
  const [navOpen, setNavOpen] = useState(() => window.innerWidth >= 1024);

  const { data: layout, error, reload } = useApi(() => castleApi.layout(slug), [slug]);
  const rooms = useMemo(() => layout?.floors.flatMap((f) => f.rooms) ?? [], [layout]);
  const docParam = params.get("doc");
  const roomId = params.get("room") || rooms[0]?.id || "";
  const shelfParam = params.get("shelf");
  const [page, setPage] = useState<{ shelf: string; offset: number } | null>(null);
  useEffect(() => { setPage(null); }, [slug, roomId]);

  // a link to a document (from Callimaco, search…): find its room and shelf first
  useEffect(() => {
    if (!docParam || params.get("room")) return;
    castleApi.locate(docParam).then((loc) => {
      if (!loc || loc.structure !== slug || !loc.room) return;
      const p = new URLSearchParams(params);
      p.set("room", loc.room);
      if (loc.shelf) p.set("shelf", loc.shelf);
      setParams(p, { replace: true });
    }).catch(() => {});
  }, [docParam, slug]); // eslint-disable-line react-hooks/exhaustive-deps

  const [room, setRoom] = useState<RoomData | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const loadRoom = useCallback(async () => {
    if (!roomId) return;
    try {
      setRoom(await castleApi.room(slug, roomId, { shelf: page?.shelf, offset: page?.offset, per_shelf: PER_SHELF }));
      setRoomError(null);
    } catch (e) {
      setRoomError(e instanceof Error ? e.message : String(e));
    }
  }, [slug, roomId, page]);
  useEffect(() => { loadRoom(); }, [loadRoom]);
  useDataChanged(useCallback(() => { reload(); loadRoom(); }, [reload, loadRoom]));

  const setQ = (patch: Record<string, string | null>, replace = true) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace });
  };
  const goRoom = (id: string) => setQ({ room: id, shelf: null, doc: null }, false);
  const focusShelf = (id: string | null) => {
    setQ({ shelf: id });
    if (id && view === "list") document.getElementById(`shelf-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const current = rooms.find((r) => r.id === roomId);
  const shelfName = room?.shelves.find((s) => s.id === shelfParam)?.name;
  useCrumbs(layout ? [
    { label: layout.name, to: `/castle/${encodeURIComponent(slug)}` },
    ...(current ? [{ label: `${room?.floor_name ?? ""} · ${current.name}`, to: placeUrl({ structure: slug, room: current.id }) }] : []),
    ...(shelfName ? [{ label: shelfName }] : []),
  ] : null, [layout, current?.id, room?.floor_name, shelfName]);

  // doors and stairs: the rooms beside this one on the same floor, and the first room of the floors above/below
  const passages = useMemo(() => {
    const out: { doors: { left?: Passage; right?: Passage }; stairs: { up?: Passage; down?: Passage } } = { doors: {}, stairs: {} };
    if (!layout || !current) return out;
    const floor = layout.floors.find((f) => f.rooms.some((r) => r.id === current.id));
    if (!floor) return out;
    const i = floor.rooms.findIndex((r) => r.id === current.id);
    const pass = (r: LayoutRoom, name?: string): Passage => ({ id: r.id, name: name ?? r.name, floor: r.floor });
    if (i > 0) out.doors.left = pass(floor.rooms[i - 1]);
    if (i < floor.rooms.length - 1) out.doors.right = pass(floor.rooms[i + 1]);
    const fi = layout.floors.indexOf(floor);
    const up = layout.floors[fi + 1], down = layout.floors[fi - 1];
    if (up) out.stairs.up = pass(up.rooms[0], up.name);
    if (down) out.stairs.down = pass(down.rooms[0], down.name);
    return out;
  }, [layout, current]);

  const selectedItem = useMemo(() => room?.shelves.flatMap((s) => s.items).find((d) => d.id === docParam) ?? null, [room, docParam]);

  if (error) return <div className="mx-auto max-w-3xl px-6 py-24"><ErrorBox message={error} />
    <Button className="mt-4" onClick={() => nav("/")}><ArrowLeft className="size-3.5" /> Torna al castello</Button></div>;
  if (!layout) return <Loading label="Apro la porta…" />;
  const t = towerByKey(slug);
  const Icon = BUILDING_ICONS[layout.icon] ?? t?.icon ?? BookOpenText;
  const hue = layout.is_system ? `var(--tower-${layout.slug})` : layout.accent_color;
  const totalShown = room?.shelves.reduce((a, s) => a + s.items.length, 0) ?? 0;

  return (
    <div className="relative h-[calc(100svh-3rem)] min-h-[580px] overflow-hidden">
      {/* ---------- the room ---------- */}
      <div className="absolute inset-0">
        {view === "3d" && room ? (
          <Suspense fallback={<Loading label="Accendo le lampade…" />}>
            <Interior3D room={room} selected={docParam} focusShelf={shelfParam} explore={explore}
              doors={passages.doors} stairs={passages.stairs}
              onSelect={(item, shelf) => setQ(item ? { doc: item.id, shelf } : { doc: null })}
              onFocusShelf={focusShelf} onGo={(r) => goRoom(r.id)} />
          </Suspense>
        ) : view === "list" && room ? (
          <ListView room={room} selected={docParam} navOpen={navOpen} hasPanel={!!docParam}
            onSelect={(d, shelf) => setQ({ doc: d.id, shelf })} onPage={(shelf, offset) => setPage({ shelf, offset })} />
        ) : roomError ? <div className="px-6 pt-28"><ErrorBox message={roomError} /></div> : <Loading label="Accendo le lampade…" />}
      </div>
      {view === "3d" && <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-bg/80 to-transparent" />}

      {/* ---------- top bar of the room: title and actions, the exit always visible ---------- */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-start justify-between gap-3 px-4 pt-16 md:px-6">
        <div className="pointer-events-auto flex min-w-0 items-center gap-2 rounded-[12px] border border-line/80 bg-surface/85 px-3 py-2 shadow-sm backdrop-blur-md">
          <button onClick={() => setNavOpen((o) => !o)} className="rounded p-1 text-subtle hover:bg-elevated hover:text-fg cursor-pointer"
            title={navOpen ? "Nascondi piani e stanze" : "Mostra piani e stanze"} aria-label={navOpen ? "Nascondi piani e stanze" : "Mostra piani e stanze"} aria-expanded={navOpen}>
            {navOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
          </button>
          <Icon className="size-4 shrink-0" style={{ color: hue }} />
          <div className="min-w-0">
            <div className="truncate font-display text-[22px] leading-none">{current?.name ?? layout.name}</div>
            <div className="mt-0.5 truncate text-[11.5px] text-subtle">
              {layout.name}{room ? `, ${room.floor_name.toLowerCase()}` : ""}{room ? `, ${room.count} ${room.count === 1 ? "documento" : "documenti"}` : ""}
            </div>
          </div>
          {layout.private && <Badge title="Il contenuto di questo edificio non viene mai inviato a servizi AI esterni"><Lock className="size-3" /> privato</Badge>}
        </div>
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          {webgl && <Segmented value={view} onChange={setView} options={[
            { value: "3d", label: <><Box className="size-3.5" /> Stanza</>, title: "La stanza in 3D" },
            { value: "list", label: <><List className="size-3.5" /> Elenco</>, title: "Gli scaffali come elenco" },
          ]} className="bg-surface/90 backdrop-blur" />}
          {view === "3d" && (
            <Button size="sm" variant={explore ? "primary" : "default"} onClick={() => setExplore((e) => !e)} aria-pressed={explore}
              title="Esplorazione: muoviti nella stanza con W A S D o le frecce; trascina per guardarti intorno">
              <Footprints className="size-3.5" /> Esplora
            </Button>
          )}
          <Button size="sm" onClick={openSearch} title="Cerca in tutto l'archivio (Ctrl K)"><Search className="size-3.5" /></Button>
          <Button size="sm" onClick={() => nav(`/assistant?tower=${encodeURIComponent(slug)}`)} title="Chiedi a Callimaco, limitato a questo edificio"><Bot className="size-3.5" /> Callimaco</Button>
          <Button size="sm" variant="primary" onClick={() => nav("/")} title="Esci e torna alla vista del castello"><DoorOpen className="size-3.5" /> Esci al castello</Button>
        </div>
      </div>

      {/* ---------- assisted navigation: floors, rooms, shelves ---------- */}
      <AnimatePresence>
        {navOpen && (
          <motion.nav initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.25 }}
            aria-label="Piani e stanze"
            className="absolute bottom-4 left-4 top-[8.5rem] z-10 flex w-[17.5rem] flex-col overflow-hidden rounded-[12px] border border-line/80 bg-surface/90 shadow-[0_18px_50px_-30px_rgb(var(--shadow)/0.8)] backdrop-blur-md md:left-6">
            <div className="flex-1 overflow-y-auto p-3">
              {layout.floors.slice().reverse().map((f) => (
                <section key={f.floor} className="mb-3">
                  <h3 className="mb-1 flex items-center gap-1.5 px-1 text-[11.5px] text-subtle"><Layers className="size-3" /> {f.name}</h3>
                  <ul className="space-y-px">
                    {f.rooms.map((r) => {
                      const on = r.id === roomId;
                      return (
                        <li key={r.id}>
                          <button onClick={() => goRoom(r.id)} aria-current={on ? "page" : undefined}
                            className={cn("flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left text-[13px] transition-colors cursor-pointer",
                              on ? "bg-elevated text-fg" : "text-muted hover:bg-elevated/60 hover:text-fg")}>
                            <span className="size-1.5 shrink-0 rounded-full" style={{ background: on ? hue : "var(--border-strong)" }} />
                            <span className="min-w-0 flex-1 truncate">{r.name}</span>
                            <span className="text-[11.5px] text-subtle tnum">{r.count}</span>
                          </button>
                          {on && r.shelves.length > 0 && (
                            <ul className="mb-1 ml-4 mt-0.5 space-y-px border-l border-line pl-2">
                              {r.shelves.map((sh) => (
                                <li key={sh.id}>
                                  <button onClick={() => focusShelf(shelfParam === sh.id ? null : sh.id)}
                                    title={`${sh.name}: ${SHELF_ORIGIN[sh.origin] ?? sh.origin}${sh.groups?.length ? ` (${sh.groups.join(", ")})` : ""}`}
                                    className={cn("flex w-full items-center gap-2 rounded-[5px] px-2 py-1 text-left text-[12.5px] cursor-pointer",
                                      shelfParam === sh.id ? "text-accent" : "text-muted hover:text-fg")}>
                                    <span className="min-w-0 flex-1 truncate">{sh.name}</span>
                                    <span className="text-[11px] text-subtle tnum">{sh.count}</span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
            <div className="space-y-1.5 border-t border-line p-3 text-[12px]">
              {current?.fallback && current.unsorted > 0 && (
                <p className="text-subtle">{current.unsorted} {current.unsorted === 1 ? "documento attende" : "documenti attendono"} una sala propria.</p>
              )}
              <Link to={`/tower/${encodeURIComponent(slug)}`} className="flex items-center gap-1.5 text-muted hover:text-accent"><List className="size-3.5" /> Tutti i documenti dell'edificio</Link>
              <Link to={`/workshop?edit=${encodeURIComponent(slug)}`} className="flex items-center gap-1.5 text-muted hover:text-accent"><Hammer className="size-3.5" /> Modifica stanze e regole</Link>
            </div>
          </motion.nav>
        )}
      </AnimatePresence>

      {/* ---------- an empty room says why, and what to do ---------- */}
      {room && room.count === 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-10 z-10 flex justify-center px-6">
          <div className="pointer-events-auto max-w-md rounded-[12px] border border-line bg-surface/92 p-4 text-[13px] shadow-sm backdrop-blur">
            <Empty icon={<Compass className="size-5" />}>
              Questa stanza è ancora vuota. I documenti arrivano qui da soli quando categoria, etichette o parole corrispondono alle sue regole, oppure quando li sposti tu.
            </Empty>
          </div>
        </div>
      )}

      {/* ---------- 3D: hints and pagination of the focused shelf ---------- */}
      {view === "3d" && room && (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center px-4">
          <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-[10px] border border-line/80 bg-surface/88 px-3 py-1.5 text-[12px] text-muted shadow-sm backdrop-blur">
            {(() => {
              const sh = room.shelves.find((s) => s.id === shelfParam);
              if (sh && sh.count > PER_SHELF) {
                const from = sh.offset + 1, to = Math.min(sh.count, sh.offset + sh.items.length);
                return <>
                  <button disabled={sh.offset === 0} onClick={() => setPage({ shelf: sh.id, offset: Math.max(0, sh.offset - PER_SHELF) })}
                    className="rounded p-0.5 hover:text-fg disabled:opacity-30 cursor-pointer" aria-label="Pagina precedente"><ChevronLeft className="size-4" /></button>
                  <span className="tnum">«{sh.name}»: {from}–{to} di {sh.count}</span>
                  <button disabled={to >= sh.count} onClick={() => setPage({ shelf: sh.id, offset: sh.offset + PER_SHELF })}
                    className="rounded p-0.5 hover:text-fg disabled:opacity-30 cursor-pointer" aria-label="Pagina successiva"><ChevronRight className="size-4" /></button>
                </>;
              }
              return explore
                ? <span>W A S D o frecce per muoverti, trascina per guardarti intorno, rotella per avvicinarti</span>
                : <span>{totalShown ? "Clicca un oggetto per leggerne la scheda, o il nome di uno scaffale per avvicinarti" : "Nessun oggetto su questi scaffali"}</span>;
            })()}
          </div>
        </div>
      )}

      {/* ---------- the card of the selected document ---------- */}
      <AnimatePresence>
        {docParam && (
          <DocCard key={docParam} id={docParam} item={selectedItem} layout={layout} onClose={() => setQ({ doc: null })}
            onMoved={() => { setQ({ doc: null }); castleChanged(); }} />
        )}
      </AnimatePresence>
    </div>
  );
}

/** The shelves of a room as a list (also the view without WebGL). */
function ListView({ room, selected, navOpen, hasPanel, onSelect, onPage }: {
  room: RoomData; selected: string | null; navOpen: boolean; hasPanel: boolean;
  onSelect: (d: ShelfItem, shelf: string) => void; onPage: (shelf: string, offset: number) => void;
}) {
  return (
    <div className={cn("h-full overflow-y-auto pb-16 pt-[9.5rem] transition-[padding] duration-300",
      navOpen ? "lg:pl-[20rem]" : "lg:pl-6", hasPanel ? "lg:pr-[24rem]" : "lg:pr-6", "px-4")}>
      <div className="mx-auto max-w-[960px]">
        {room.room.description && <p className="font-read mb-6 max-w-2xl text-[15.5px] italic text-muted">{room.room.description}</p>}
        {room.shelves.map((sh) => (
          <section key={sh.id} id={`shelf-${sh.id}`} className="mb-10 scroll-mt-40">
            <div className="mb-2 flex items-baseline justify-between gap-3 border-b border-line pb-1.5">
              <h2 className="font-display text-[26px] leading-none">{sh.name}</h2>
              <span className="text-[12px] text-subtle">{sh.count} {sh.count === 1 ? "documento" : "documenti"}, {SHELF_ORIGIN[sh.origin] ?? sh.origin}</span>
            </div>
            {sh.groups?.length ? <p className="mb-2 text-[12px] text-subtle">Riunisce: {sh.groups.join(", ")}</p> : null}
            <ul className="divide-y divide-line">
              {sh.items.map((d) => (
                <li key={d.id}>
                  <button onClick={() => onSelect(d, sh.id)} aria-current={selected === d.id ? "true" : undefined}
                    className={cn("flex w-full items-center gap-3 px-1 py-2 text-left transition-colors cursor-pointer hover:bg-elevated/50", selected === d.id && "bg-accent-soft/50")}>
                    <TypeIcon type={d.type} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-read text-[15px]">{d.title}</span>
                      <span className="block truncate text-[11.5px] text-subtle">{OBJECT_LABEL[d.object]}, {label.type(d.type)}{d.category ? `, ${d.category}` : ""}</span>
                    </span>
                    <span className="shrink-0 text-[11.5px] text-subtle tnum">{formatDate(d.updated ?? d.created)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {sh.count > PER_SHELF && (
              <div className="mt-2 flex items-center justify-end gap-2 text-[12px] text-subtle">
                <span className="tnum">{sh.offset + 1}–{sh.offset + sh.items.length} di {sh.count}</span>
                <Button size="sm" variant="ghost" disabled={sh.offset === 0} onClick={() => onPage(sh.id, Math.max(0, sh.offset - PER_SHELF))}><ChevronLeft className="size-3.5" /> Precedenti</Button>
                <Button size="sm" variant="ghost" disabled={sh.offset + sh.items.length >= sh.count} onClick={() => onPage(sh.id, sh.offset + PER_SHELF)}>Successivi <ChevronRight className="size-3.5" /></Button>
              </div>
            )}
          </section>
        ))}
        {!room.shelves.length && <Empty>Nessun documento in questa stanza.</Empty>}
      </div>
    </div>
  );
}

/** The card of a document: preview, details, links, and where to move it (logical only). */
function DocCard({ id, item, layout, onClose, onMoved }: {
  id: string; item: ShelfItem | null; layout: StructureLayout; onClose: () => void; onMoved: () => void;
}) {
  const nav = useNavigate();
  const toast = useToast();
  const { data: doc } = useApi(() => api.get(id), [id]);
  const [busy, setBusy] = useState(false);
  const title = doc?.title ?? item?.title ?? "…";
  const roomsOfBuilding = layout.floors.flatMap((f) => f.rooms.map((r) => ({ ...r, floorName: f.name })));
  const explicitRoom = typeof doc?.frontmatter?.room === "string" ? String(doc.frontmatter.room) : "";
  const move = async (set: Record<string, unknown>, unset: string[], what: string) => {
    setBusy(true);
    try {
      await api.patch(id, set, unset, what);
      toast({ tone: "ok", text: `${what}. Il file resta dov'è: cambia solo la sua collocazione nel castello.` });
      onMoved();
    } catch (e) {
      toast({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally { setBusy(false); }
  };
  const tags = doc?.tags ?? item?.tags ?? [];
  const links = [...(doc?.outgoing ?? []).filter((l) => l.doc).map((l) => ({ id: l.doc!.id, title: l.doc!.title, rel: l.rel, dir: "→" })),
    ...(doc?.backlinks ?? []).map((b) => ({ id: b.id, title: b.title, rel: b.rel, dir: "←" }))].slice(0, 8);
  return (
    <motion.aside initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.25 }}
      aria-label={`Scheda: ${title}`}
      className="absolute bottom-4 right-4 top-[8.5rem] z-20 flex w-[min(23rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-[12px] border border-line/80 bg-surface/95 shadow-[0_18px_50px_-24px_rgb(var(--shadow)/0.9)] backdrop-blur-md md:right-6">
      <div className="flex items-start gap-3 border-b border-line p-4">
        <TypeIcon type={doc?.type ?? item?.type} />
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-[24px] leading-[1.05]">{title}</h2>
          <p className="mt-1 text-[12px] text-subtle">{item ? `${OBJECT_LABEL[item.object]}, ` : ""}{label.type(doc?.type ?? item?.type)}</p>
        </div>
        <button onClick={onClose} className="rounded p-1 text-subtle hover:bg-elevated hover:text-fg cursor-pointer" aria-label="Chiudi la scheda"><X className="size-4" /></button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-[13px]">
        {(doc?.excerpt ?? item?.excerpt) && <p className="font-read text-[15px] leading-relaxed text-muted line-clamp-[8]">{doc?.excerpt ?? item?.excerpt}</p>}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {(doc?.category ?? item?.category) && <><dt className="text-subtle">Categoria</dt><dd>{doc?.category ?? item?.category}</dd></>}
          <dt className="text-subtle">Creato</dt><dd className="tnum">{formatDate(doc?.created ?? item?.created)}</dd>
          <dt className="text-subtle">Modificato</dt><dd className="tnum">{formatDate(doc?.updated ?? item?.updated)}</dd>
          {(doc?.event_date ?? item?.event_date) && <><dt className="text-subtle">Data evento</dt><dd className="tnum">{formatDate(doc?.event_date ?? item?.event_date)}</dd></>}
          {item?.room_origin && <><dt className="text-subtle">In questa stanza</dt><dd>{item.room_origin === "explicit" ? "scelta da te" : item.room_origin === "rules" ? "dalle regole della stanza" : "nessuna sala più adatta"}</dd></>}
        </dl>
        {tags.length > 0 && <div className="flex flex-wrap gap-1">{tags.map((t) => <Tag key={t}>{t}</Tag>)}</div>}
        {links.length > 0 && (
          <div>
            <h3 className="mb-1 text-[11.5px] text-subtle">Collegamenti</h3>
            <ul className="space-y-0.5">
              {links.map((l, i) => <li key={`${l.id}-${i}`}><Link to={docUrl(l.id)} className="text-muted hover:text-accent">{l.dir} {l.title}</Link></li>)}
            </ul>
          </div>
        )}
        <div className="space-y-2 rounded-[8px] border border-line p-3">
          <h3 className="text-[11.5px] text-subtle">Collocazione nel castello (il file non si sposta)</h3>
          <Select className="w-full" aria-label="Stanza" disabled={busy} value={explicitRoom}
            onChange={(e) => e.target.value ? move({ room: e.target.value }, [], `Spostato in «${roomsOfBuilding.find((r) => r.id === e.target.value)?.name}»`) : move({}, ["room"], "Stanza tornata automatica")}>
            <option value="">Stanza automatica (dalle regole)</option>
            {roomsOfBuilding.map((r) => <option key={r.id} value={r.id}>{r.floorName}: {r.name}</option>)}
          </Select>
          <Select className="w-full" aria-label="Edificio" disabled={busy} value=""
            onChange={(e) => e.target.value && move({ tower: e.target.value }, ["room", "shelf"], `Spostato in ${towerByKey(e.target.value)?.name ?? e.target.value}`)}>
            <option value="">Sposta in un altro edificio…</option>
            {allBuildings().filter((b) => b.key !== layout.slug).map((b) => <option key={b.key} value={b.key}>{b.name}</option>)}
          </Select>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 border-t border-line p-3">
        <Button variant="primary" onClick={() => nav(docUrl(id))}><ExternalLink className="size-3.5" /> Apri il contenuto completo</Button>
        <Button variant="ghost" onClick={() => nav(`/assistant?tower=${encodeURIComponent(layout.slug)}&q=${encodeURIComponent(`Quali documenti sono collegati a «${title}»?`)}`)}>
          <Bot className="size-3.5" /> Simili
        </Button>
      </div>
    </motion.aside>
  );
}
