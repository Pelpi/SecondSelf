// THE CASTLE: the home of SELF CASTLE. A 3D castle (SVG without WebGL) made from real counts,
// with the essentials around it: totals, active projects, latest imports, recent activity,
// local AI and import status, a quick question to Callimaco and the global search.
// Files dropped on the castle go to the Ingestion Chamber; dropped on a tower, that tower is
// proposed as their category (the user still confirms each item before it is archived).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { ArrowUpRight, BookOpen, Bot, Cpu, DoorOpen, Feather, FileUp, Hammer, History, Lock, Plus, RotateCcw, Search, Sparkles, Star, Upload } from "lucide-react";
import { api, docUrl, type DocSummary, type TowerKey } from "../lib/api";
import { ai, type AIStatus } from "../lib/ai";
import { label } from "../lib/i18n";
import { useShell } from "../lib/shell";
import { roomOf } from "../lib/rooms";
import { allBuildings, towerByKey, type Tower } from "../lib/towers";
import { activeStructures, useCastle } from "../lib/castle";
import { markOpening } from "../lib/transition";
import { TypeIcon } from "../lib/types";
import { useApi, useDataChanged } from "../lib/useApi";
import { hasWebGL } from "../lib/webgl";
import { filesFromDrop, handOff, hasFiles } from "../lib/drop";
import { cn, relativeTime, stampAgo } from "../lib/utils";
import { QuickCapture } from "../components/QuickCapture";
import { CastleFallback } from "../components/CastleFallback";
import { CastleMark } from "../components/CastleMark";
import { AnimatedNumber, Button, DocRow, Empty, Kbd, Loading, PriorityBadge, ProgressBar, Segmented, StatusBadge } from "../components/ui";
import type { CastleData, CastleHandle } from "../three/Castle3D";

const Castle3D = lazy(() => import("../three/Castle3D"));
import { EnvControl } from "../components/EnvControl";
import { useEnvironment } from "../lib/environment";
const ease = [0.22, 1, 0.36, 1] as const;

function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3 border-b border-line pb-2">
      <h2 className="font-display text-[28px] leading-none">{children}</h2>
      {action}
    </div>
  );
}

const MoreLink = ({ to, children }: { to: string; children: ReactNode }) =>
  <Link to={to} className="text-[12px] text-subtle transition-colors hover:text-accent">{children}</Link>;

/** Where a drop over the castle lands: a tower, the keep, or the castle as a whole. */
type Target = TowerKey | "keep" | null;

function AIState({ s }: { s: AIStatus | null | "error" }) {
  if (s === null) return <span className="text-subtle">verifico…</span>;
  if (s === "error") return <span className="text-danger">stato non disponibile</span>;
  if (!s.chat) return <span className="text-subtle">nessun modello configurato: l'archivio funziona senza AI</span>;
  const prov = s.providers.find((p) => p.id === s.chat!.provider_id);
  const bad = prov?.status === "error";
  return (
    <span className={bad ? "text-warn" : "text-muted"}>
      {s.chat.local ? "Locale" : "Esterno"}: {s.chat.model}
      {bad ? ", non raggiungibile all'ultima prova" : prov?.status === "ok" ? ", pronto" : ""}
    </span>
  );
}

export function Dashboard() {
  const { openNew, openSearch, openCapture } = useShell();
  const nav = useNavigate();
  const { data, reload } = useApi(api.dashboard);
  const [aiStatus, setAiStatus] = useState<AIStatus | null | "error">(null);
  const castleInfo = useCastle();
  const buildings = useMemo(() => activeStructures(castleInfo), [castleInfo]);
  const cards: Tower[] = useMemo(() => (castleInfo ? allBuildings() : []).filter((t) => buildings.some((b) => b.slug === t.key)), [castleInfo, buildings]);
  const [shelves, setShelves] = useState<Record<string, DocSummary[]>>({});
  const loadShelves = useCallback(async () => {
    const keys = buildings.slice(0, 16).map((b) => b.slug);
    const res = await Promise.all(keys.map((k) => api.tower(k, 3).catch(() => null)));
    setShelves(Object.fromEntries(keys.map((k, i) => [k, res[i]?.recent ?? []])));
  }, [buildings]);
  useEffect(() => { ai.status().then(setAiStatus).catch(() => setAiStatus("error")); }, []);
  useEffect(() => { loadShelves(); }, [loadShelves]);
  useDataChanged(useCallback(() => { reload(); loadShelves(); }, [reload, loadShelves]));
  const [recentTab, setRecentTab] = useState<"modified" | "created">("modified");
  const webgl = useMemo(() => hasWebGL(), []);
  const [envSettings] = useEnvironment();
  const castle = useRef<CastleHandle>(null);
  const [dragging, setDragging] = useState(false);
  const [target, setTarget] = useState<Target>(null);
  const [question, setQuestion] = useState("");

  const castleData: CastleData = useMemo(() => ({ buildings, total: data?.metrics.documents ?? 0 }), [buildings, data]);

  // a click on a building flies to its door and enters it; the keep opens the Great Archive (the library)
  const openTower = useCallback((k: TowerKey | "keep") => nav(k === "keep" ? "/library" : `/castle/${encodeURIComponent(k)}`), [nav]);

  // drag-and-drop onto the castle (3D picking, or the SVG element under the pointer)
  const pick = (e: React.DragEvent): Target => {
    if (castle.current) return castle.current.pick(e.clientX, e.clientY);
    const el = (document.elementFromPoint(e.clientX, e.clientY) as Element | null)?.closest("[data-tower]");
    return (el?.getAttribute("data-tower") as Target) ?? null;
  };
  const onDragOver = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setDragging(true);
    setTarget(pick(e));
  };
  const onDrop = async (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const t = pick(e);
    setDragging(false); setTarget(null);
    const files = await filesFromDrop(e.dataTransfer);
    if (!files.length) return;
    handOff(files, t && t !== "keep" ? t : null);
    nav("/import");
  };

  if (!data) return <Loading label="Sto aprendo le porte del castello…" />;
  const m = data.metrics;
  const hour = new Date().getHours();
  const greeting = hour < 5 ? "Buonanotte" : hour < 12 ? "Buongiorno" : hour < 18 ? "Buon pomeriggio" : "Buonasera";
  const last = data.continue[0];
  const totalTyped = data.by_type.reduce((a, b) => a + b.n, 0) || 1;
  const recent = recentTab === "modified" ? data.recent_modified : data.recent_created;
  const dropTower = target && target !== "keep" ? towerByKey(target) : null;
  const ask = (e: React.FormEvent) => {
    e.preventDefault();
    if (question.trim()) nav(`/assistant?q=${encodeURIComponent(question.trim())}`);
  };

  return (
    <div className="pb-20">
      {/* ---------- THE CASTLE ---------- */}
      <section className="relative h-[100svh] min-h-[620px] overflow-hidden" aria-labelledby="castle-title"
        onDragOver={onDragOver} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { setDragging(false); setTarget(null); } }} onDrop={onDrop}>
        <div className="absolute inset-0 bg-[radial-gradient(110%_90%_at_55%_45%,var(--surface),var(--bg)_75%)]" />
        <motion.div initial={{ opacity: 0, scale: 0.985 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 1.4, ease }}
          className="absolute inset-0">
          {webgl && envSettings.view === "3d" ? (
            <Suspense fallback={<div className="absolute inset-0 px-6 pt-16"><CastleFallback data={castleData} onOpen={openTower} dropTarget={target} /></div>}>
              <Castle3D ref={castle} data={castleData} onOpen={openTower} dropTarget={target} />
            </Suspense>
          ) : <div className="absolute inset-0 px-6 pt-16"><CastleFallback data={castleData} onOpen={openTower} dropTarget={target} /></div>}
        </motion.div>
        <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-bg/70 to-transparent" />
        <div className="absolute right-5 top-16 z-20 md:right-8"><EnvControl webgl={webgl} /></div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-bg to-transparent" />

        {dragging && (
          <div className="pointer-events-none absolute inset-3 z-20 flex items-end justify-center rounded-[10px] border-2 border-dashed border-accent/60 bg-accent-soft/40 pb-6">
            <div className="rounded-[6px] border border-line bg-surface px-4 py-2 text-[13px] shadow-sm">
              {dropTower ? <>Rilascia su <b style={{ color: dropTower.hue }}>{dropTower.name}</b>: sarà l'edificio proposto per questi file.</>
                : <>Rilascia nel castello per portare i file alla Camera d'Ingresso. Puoi anche puntare una torre o un edificio.</>}
            </div>
          </div>
        )}

        <div className="pointer-events-none relative mx-auto flex h-full max-w-[1600px] flex-col px-5 pb-8 pt-20 md:px-8">
          <div className="pointer-events-auto w-full max-w-[27rem] rounded-[16px] border border-line/80 bg-surface/78 p-5 shadow-[0_18px_50px_-30px_rgb(var(--shadow)/0.8)] backdrop-blur-md">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8 }} className="flex items-center gap-3 text-subtle">
              <CastleMark className="size-5 text-accent" />
              <span className="font-display-italic text-[17px]">The Knowledge Castle</span>
              <span className="h-px w-8 bg-line-strong" />
              <span className="text-[12.5px] first-letter:uppercase">{new Date().toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" })}</span>
            </motion.div>
            <motion.h1 id="castle-title" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1.0, ease }}
              className="font-display mt-3 text-[44px] leading-[0.95] md:text-[52px]">
              {greeting}.
            </motion.h1>
            <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1.0, delay: 0.15, ease }}
              className="font-read mt-3 text-[16.5px] leading-[1.5] text-muted">
              {data.is_empty ? (
                <>Il castello è costruito e le torri sono vuote. Nulla viene inventato: ogni documento lo porti tu, scrivendo, importando o partendo da bozze guidate.</>
              ) : (
                <>
                  {buildings.length > 4 ? `Le torri e gli edifici del castello custodiscono` : "Le quattro torri custodiscono"} {m.documents} {m.documents === 1 ? "documento" : "documenti"}.{" "}
                  {last ? <>L'ultimo aperto è <Link to={docUrl(last.id)} state={{ peek: last }} className="italic text-fg transition-colors hover:text-accent">{last.title}</Link>, {relativeTime(last.opened_at)}.</>
                    : m.inbox > 0 ? <>Nello Scriptorium ci sono scritti in attesa di essere catalogati.</> : null}
                </>
              )}
            </motion.p>

            <motion.form initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, delay: 0.25 }} onSubmit={ask}
              className="mt-4 flex items-center gap-2 rounded-[8px] border border-line bg-surface/90 p-1.5 pl-3 shadow-[0_10px_30px_-22px_rgb(var(--shadow)/0.7)] backdrop-blur">
              <Bot className="size-4 shrink-0 text-accent" />
              <input value={question} onChange={(e) => setQuestion(e.target.value)} aria-label="Domanda per Callimaco"
                placeholder="Chiedi a Callimaco, il bibliotecario…" className="h-8 min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-subtle" />
              <Button type="submit" variant="primary" size="sm" disabled={!question.trim()}>Chiedi</Button>
            </motion.form>

            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, delay: 0.35 }} className="mt-3 flex flex-wrap gap-2">
              {data.is_empty ? (
                <>
                  <Button variant="primary" onClick={() => nav("/onboarding")}><Sparkles className="size-3.5" /> Primi passi guidati</Button>
                  <Button onClick={() => nav("/import")}><FileUp className="size-3.5" /> Importa file</Button>
                  <Button onClick={() => openNew()}><Plus className="size-3.5" /> Scrivi un documento</Button>
                </>
              ) : (
                <>
                  {last && <Button variant="primary" onClick={() => nav(docUrl(last.id), { state: { peek: last } })} title={last.title}><BookOpen className="size-3.5" /> Riprendi la lettura</Button>}
                  <Button onClick={openSearch}><Search className="size-3.5" /> Cerca <Kbd>Ctrl K</Kbd></Button>
                  <Button onClick={() => nav("/import")}><Upload className="size-3.5" /> Importa</Button>
                  <Button variant="ghost" onClick={openCapture}><Feather className="size-3.5" /> Annota</Button>
                  <Button variant="ghost" onClick={() => nav("/workshop?new=1")} title="Il Laboratorio dell'Architetto"><Hammer className="size-3.5" /> Costruisci una nuova struttura</Button>
                </>
              )}
            </motion.div>
          </div>

          <div className="mt-auto grid gap-4 pt-6 lg:grid-cols-[minmax(0,30rem)_1fr_minmax(0,19rem)] lg:items-end">
            <motion.dl initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.45 }}
              className="pointer-events-auto grid grid-cols-2 gap-px overflow-hidden rounded-[12px] border border-line/80 bg-line/60 shadow-[0_18px_50px_-30px_rgb(var(--shadow)/0.8)] backdrop-blur-md sm:grid-cols-4">
              {([["Documenti", m.documents, "/library"], ["Progetti attivi", m.active_projects, "/projects"],
                ["Da catalogare", m.inbox, "/inbox"], ["Collegamenti", m.links, "/graph"]] as const).map(([l, v, to]) => (
                <Link key={l} to={to} className="group bg-surface/80 px-3.5 py-2.5 transition-colors hover:bg-surface">
                  <dd className="font-display text-[28px] leading-none text-fg tnum transition-colors group-hover:text-accent"><AnimatedNumber value={v} /></dd>
                  <dt className="mt-1.5 text-[11.5px] leading-tight text-subtle">{l}</dt>
                </Link>
              ))}
            </motion.dl>
            <span className="hidden lg:block" />
            <motion.aside initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.8, delay: 0.5, ease }}
              className="pointer-events-auto rounded-[12px] border border-line/80 bg-surface/80 p-3.5 text-[12.5px] shadow-[0_18px_50px_-30px_rgb(var(--shadow)/0.8)] backdrop-blur-md" aria-label="Stato del castello">
              <div className="flex items-center gap-2"><Cpu className="size-3.5 text-subtle" /><span className="font-medium">AI</span>
                <span className="min-w-0 flex-1 truncate text-right"><AIState s={aiStatus} /></span></div>
              <div className="mt-2 flex items-center gap-2"><Upload className="size-3.5 text-subtle" /><span className="font-medium">Importazioni</span>
                <span className="flex-1 text-right text-muted">
                  {data.pending_imports ? <Link to="/import" className="text-warn hover:underline">{data.pending_imports} in attesa di conferma</Link> : "nessuna in sospeso"}
                </span></div>
              {data.recent_imports.length > 0 && (
                <ul className="mt-2 space-y-0.5 border-t border-line pt-2">
                  {data.recent_imports.slice(0, 3).map((d) => (
                    <li key={d.path} className="flex items-center gap-2">
                      <span className="size-1.5 shrink-0 rounded-full" style={{ background: towerByKey(d.tower)?.hue ?? "var(--border-strong)" }} />
                      <Link to={docUrl(d.id)} className="truncate text-muted hover:text-fg">{d.title}</Link>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
                <span className="text-subtle">Trascina file o cartelle sul castello</span>
                {webgl && <button onClick={() => castle.current?.reset()} className="rounded p-1 text-subtle hover:bg-elevated hover:text-fg cursor-pointer" title="Riporta la vista iniziale" aria-label="Riporta la vista iniziale"><RotateCcw className="size-3.5" /></button>}
              </div>
            </motion.aside>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1440px] px-6 md:px-10">
        {/* ---------- The four towers ---------- */}
        <section className="pt-14" aria-labelledby="towers-title">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <h2 id="towers-title" className="font-display text-[40px] leading-none">{cards.length > 4 ? "Le torri e gli edifici" : "Le quattro torri"}</h2>
            <div className="flex items-center gap-4">
              <p className="hidden max-w-sm text-right text-[12.5px] text-subtle md:block">Viste dello stesso archivio: ogni documento sta in un edificio, nessun file viene spostato o copiato.</p>
              <Button onClick={() => nav("/workshop?new=1")}><Plus className="size-3.5" /> Costruisci una nuova struttura</Button>
            </div>
          </div>
          <div className="grid gap-px overflow-hidden rounded-[8px] border border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
            {cards.map((t, i) => {
              const c = buildings.find((x) => x.slug === t.key);
              const docs = shelves[t.key] ?? [];
              return (
                <TowerCard key={t.key} index={i} tower={t} count={c?.count ?? 0} docs={docs}
                  onDropFiles={(files) => { handOff(files, t.key); nav("/import"); }} />
              );
            })}
          </div>
        </section>

        {/* ---------- Daily work ---------- */}
        <div className="mt-16 grid gap-12 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-14">
            <section>
              <SectionTitle action={<span className="text-[12px] text-subtle">aperti su questo computer</span>}>Sul leggio</SectionTitle>
              {data.continue.length ? (
                <div className="grid gap-x-6 sm:grid-cols-2">
                  {data.continue.map((d) => (
                    <Link key={d.path} to={docUrl(d.id)} state={{ peek: d }} viewTransition onClick={markOpening}
                      className="group flex items-center gap-3 rounded-[6px] px-1 py-2 transition-colors hover:bg-elevated/50">
                      <TypeIcon type={d.type} />
                      <div className="min-w-0 flex-1">
                        <div data-vt-title className="truncate font-read text-[15.5px] font-medium transition-colors group-hover:text-accent">{d.title}</div>
                        <div className="text-[11.5px] text-subtle">{label.type(d.type)}, aperto {relativeTime(d.opened_at)}</div>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : <Empty>I documenti che apri si posano qui, così puoi riprenderli al volo.</Empty>}
            </section>

            <section>
              <SectionTitle action={<MoreLink to="/projects">Tutti i progetti</MoreLink>}>Opere in corso</SectionTitle>
              {data.active_projects.length ? (
                <div className="divide-y divide-line">
                  {data.active_projects.map((p) => (
                    <Link key={p.path} to={docUrl(p.id)} state={{ peek: p }} viewTransition onClick={markOpening} className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 py-3.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span data-vt-title className="font-display truncate text-[23px] leading-tight transition-colors group-hover:text-accent">{p.title}</span>
                        <PriorityBadge value={p.priority} />
                      </div>
                      <span className="text-right text-[11.5px] text-subtle tnum">{p.tasks_total ? `${p.tasks_done} di ${p.tasks_total} attività` : "nessuna attività"}</span>
                      <ProgressBar value={p.progress} className="col-span-2" />
                    </Link>
                  ))}
                </div>
              ) : <Empty>Nessun progetto con stato “Attivo”.</Empty>}
              {data.projects_to_review.length > 0 && (
                <p className="mt-3 rounded-[6px] border border-warn/25 bg-warn/5 px-3 py-2 text-[12.5px] text-warn">
                  Da confermare: {data.projects_to_review.map((p, i) => <span key={p.id}>{i ? ", " : ""}<Link to={docUrl(p.id)} className="underline underline-offset-2">{p.title}</Link></span>)}. Non è detto che siano ancora in corso.
                </p>
              )}
            </section>

            <section>
              <SectionTitle action={<Segmented value={recentTab} onChange={setRecentTab} options={[{ value: "modified", label: "Modificati" }, { value: "created", label: "Creati" }]} />}>Manoscritti recenti</SectionTitle>
              {recent.length
                ? <div className="-mx-4">{recent.map((d) => <DocRow key={d.path} doc={d} dateField={recentTab === "created" ? "created" : "updated"} />)}</div>
                : <Empty>Nessun documento ancora.</Empty>}
            </section>
          </div>

          <aside className="min-w-0 space-y-14">
            <section>
              <SectionTitle action={<MoreLink to="/inbox">Apri l'Inbox</MoreLink>}>Lo Scriptorium</SectionTitle>
              <QuickCapture />
              {data.inbox.length > 0 && (
                <ul className="mt-4 divide-y divide-line">
                  {data.inbox.map((d) => (
                    <li key={d.path}>
                      <Link to={`/inbox?item=${encodeURIComponent(d.id)}`} className="flex items-center gap-2 py-2 text-[13px] transition-colors hover:text-accent">
                        <span className="flex-1 truncate">{d.title}</span><StatusBadge value={d.inbox_status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <SectionTitle action={<MoreLink to="/favorites"><Star className="mr-1 inline size-3.5 align-[-2px]" />Tutti</MoreLink>}>Preferiti</SectionTitle>
              {data.favorites.length ? (
                <ul className="space-y-0.5">
                  {data.favorites.map((d) => (
                    <li key={d.path}>
                      <Link to={docUrl(d.id)} state={{ peek: d }} viewTransition onClick={markOpening} className="flex items-center gap-2 py-1.5 transition-colors hover:text-accent">
                        <TypeIcon type={d.type} size="sm" /><span data-vt-title className="truncate font-read text-[15px]">{d.title}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : <Empty>Usa la stella in un documento per tenerlo qui.</Empty>}
            </section>

            {data.by_type.length > 0 && (
              <section>
                <SectionTitle>Composizione</SectionTitle>
                <div className="flex h-2 overflow-hidden rounded-full bg-elevated" role="img" aria-label="Documenti per tipo">
                  {data.by_type.map((t) => <div key={t.type ?? "-"} style={{ width: `${(t.n / totalTyped) * 100}%`, background: roomOf(t.type).hue }} title={`${label.type(t.type)}: ${t.n}`} className="border-r border-surface last:border-0" />)}
                </div>
                <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-0.5">
                  {data.by_type.map((t) => (
                    <li key={t.type ?? "-"}>
                      <Link to={`/library?type=${t.type ?? ""}`} className="flex items-center gap-2 py-0.5 text-[12.5px] transition-colors hover:text-accent">
                        <TypeIcon type={t.type} size="sm" /><span className="flex-1 truncate">{label.type(t.type)}</span><span className="text-subtle tnum">{t.n}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[11.5px] text-subtle">{m.identity_aspects_covered} di {m.identity_aspects_total} aspetti dell'identità documentati.</p>
              </section>
            )}

            <section>
              <SectionTitle>Registro delle attività</SectionTitle>
              {data.activity.length ? (
                <ol className="relative ml-1 border-l border-line">
                  {data.activity.map((a) => (
                    <li key={a.key} className="relative pb-3 pl-4 text-[12.5px]">
                      <span className="absolute -left-[3.5px] top-[7px] size-[6px] rounded-full bg-line-strong" />
                      {a.doc && !a.doc.archived ? <Link to={docUrl(a.doc.id)} className="font-medium transition-colors hover:text-accent">{a.doc.title}</Link> : <span className="font-medium">{a.title ?? a.doc_id}</span>}
                      <span className="text-muted"> {label.action(a.action)}</span>
                      <div className="text-[11px] text-subtle">{stampAgo(a.at)}, {a.device}</div>
                    </li>
                  ))}
                </ol>
              ) : <Empty icon={<History className="size-5" />}>Nessuna attività registrata.</Empty>}
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}

/** A tower on the home page: real count, the latest documents, and a drop zone for files. */
function TowerCard({ tower: t, count, docs, index, onDropFiles }: {
  tower: Tower; count: number; docs: DocSummary[]; index: number;
  onDropFiles: (files: Awaited<ReturnType<typeof filesFromDrop>>) => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.6, delay: index * 0.06, ease }}
      onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={async (e) => { if (!hasFiles(e)) return; e.preventDefault(); setOver(false); onDropFiles(await filesFromDrop(e.dataTransfer)); }}
      className={cn("group relative flex min-h-[260px] flex-col bg-surface p-6 transition-colors duration-500 hover:bg-elevated/40", over && "bg-elevated/70")}>
      <span className="absolute inset-x-0 top-0 h-[3px] origin-left scale-x-[0.2] transition-transform duration-700 ease-[var(--ease-library)] group-hover:scale-x-100" style={{ background: t.hue }} />
      <Link to={t.to} className="relative flex items-start justify-between gap-4 after:absolute after:-inset-6 after:content-['']" aria-label={`${t.name}: ${count} documenti`}>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[12px] text-subtle">
            <t.icon className="size-3.5" style={{ color: t.hue }} strokeWidth={1.8} />
            {t.system === false ? t.type : t.short}{t.private && <><Lock className="ml-1 size-3" /> {t.system === false ? "privato" : "privata"}</>}
          </div>
          <h3 className="font-display mt-1 text-[29px] leading-[1.02]">{t.name}</h3>
        </div>
        <div className="font-display text-[40px] leading-none tnum" style={{ color: t.hue }}><AnimatedNumber value={count} /></div>
      </Link>
      <p className="relative mt-2 text-[12.5px] leading-relaxed text-muted">{t.holds}</p>
      <ul className="relative z-10 mt-auto space-y-1 pt-5">
        {docs.length ? docs.map((d) => (
          <li key={d.path} className="min-w-0">
            <Link to={docUrl(d.id)} state={{ peek: d }} viewTransition onClick={markOpening} className="flex min-w-0 items-center gap-2 text-muted transition-colors hover:text-fg">
              <span className="h-px w-3 shrink-0" style={{ background: t.hue }} />
              <span data-vt-title className="truncate font-read text-[14.5px]">{d.title}</span>
            </Link>
          </li>
        )) : <li className="font-read text-[14px] italic text-subtle">Ancora nessun documento. Trascina qui dei file.</li>}
        <li className="pt-2">
          <Link to={`/castle/${encodeURIComponent(t.key)}`} className="inline-flex items-center gap-1.5 text-[12.5px] text-subtle transition-colors hover:text-accent">
            <DoorOpen className="size-3.5" /> Entra: piani, stanze e scaffali
          </Link>
        </li>
      </ul>
      {over && <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-[6px] border-2 border-dashed text-[13px]" style={{ borderColor: t.hue, color: t.hue }}>
        <ArrowUpRight className="mr-1 size-4" /> Importa in {t.name}
      </div>}
    </motion.div>
  );
}
