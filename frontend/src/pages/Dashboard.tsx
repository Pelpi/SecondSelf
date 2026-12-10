import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { BookOpen, Feather, FileUp, History, Plus, Search, Sparkles, Star } from "lucide-react";
import { api, docUrl, type DocSummary } from "../lib/api";
import { label } from "../lib/i18n";
import { useShell } from "../lib/shell";
import { ROOMS, roomCounts, roomOf, type RoomKey } from "../lib/rooms";
import { markOpening } from "../lib/transition";
import { TypeIcon } from "../lib/types";
import { useApi, useDataChanged } from "../lib/useApi";
import { hasWebGL } from "../lib/webgl";
import { relativeTime, stampAgo } from "../lib/utils";
import { QuickCapture } from "../components/QuickCapture";
import { HallFallback } from "../components/HallFallback";
import { Portico } from "../components/Sidebar";
import { AnimatedNumber, Button, DocRow, Empty, Kbd, Loading, PriorityBadge, ProgressBar, Segmented, StatusBadge } from "../components/ui";
import type { HallData } from "../three/GreatHall";

const GreatHall = lazy(() => import("../three/GreatHall"));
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


export function Dashboard() {
  const { openNew, openSearch, openCapture } = useShell();
  const nav = useNavigate();
  const { data, reload } = useApi(api.dashboard);
  const [shelves, setShelves] = useState<Record<string, DocSummary[]>>({});
  const loadShelves = useCallback(async () => {
    const rooms = ROOMS.filter((r) => r.types.length);
    const res = await Promise.all(rooms.map((r) => api.library({ type: r.types.join(","), limit: 3, sort: "updated" }).catch(() => null)));
    setShelves(Object.fromEntries(rooms.map((r, i) => [r.key, res[i]?.items ?? []])));
  }, []);
  useEffect(() => { loadShelves(); }, [loadShelves]);
  useDataChanged(useCallback(() => { reload(); loadShelves(); }, [reload, loadShelves]));
  const [recentTab, setRecentTab] = useState<"modified" | "created">("modified");
  const webgl = useMemo(() => hasWebGL(), []);

  const counts = useMemo(() => roomCounts(data?.by_type ?? []), [data]);
  const hall: HallData = useMemo(() => ({
    rooms: ROOMS.filter((r) => r.key !== "archive").map((r) => ({ key: r.key, name: r.name, plain: r.plain, hue: r.hue, count: counts[r.key] })),
    archive: counts.archive,
  }), [counts]);

  if (!data) return <Loading label="Sto accendendo le luci…" />;
  const m = data.metrics;
  const hour = new Date().getHours();
  const greeting = hour < 5 ? "Buonanotte" : hour < 12 ? "Buongiorno" : hour < 18 ? "Buon pomeriggio" : "Buonasera";
  const last = data.continue[0];
  const totalTyped = data.by_type.reduce((a, b) => a + b.n, 0) || 1;
  const openRoom = (k: RoomKey) => nav(ROOMS.find((r) => r.key === k)!.to);
  const recent = recentTab === "modified" ? data.recent_modified : data.recent_created;
  // "added this week", from the newest-created list (8 items): "8+" when the list is entirely this week
  const weekAgo = Date.now() - 7 * 86400e3;
  const newThisWeek = data.recent_created.filter((d) => d.created && Date.parse(d.created) >= weekAgo).length;
  const newLabel = `${newThisWeek}${newThisWeek && newThisWeek === data.recent_created.length && newThisWeek >= 8 ? "+" : ""}`;

  return (
    <div className="pb-20">
      {/* ---------- The Atrio: the entrance hall ---------- */}
      <section className="relative overflow-hidden border-b border-line">
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1.6, ease }}
          className="absolute inset-0 h-full lg:left-[18%]">
          {webgl ? (
            <Suspense fallback={<div className="absolute inset-0 lg:left-[22%]"><HallFallback data={hall} onOpen={openRoom} /></div>}>
              <GreatHall data={hall} onOpen={openRoom} />
            </Suspense>
          ) : <div className="absolute inset-0 px-6 pt-8 lg:left-[22%]"><HallFallback data={hall} onOpen={openRoom} /></div>}
        </motion.div>
        {/* light from the left keeps the text legible over the hall */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-bg via-bg/85 to-transparent lg:via-35% lg:to-62%" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-bg to-transparent" />

        <div className="pointer-events-none relative mx-auto flex min-h-[620px] max-w-[1440px] flex-col justify-center px-6 py-14 md:px-10 lg:min-h-[680px]">
          <div className="pointer-events-auto max-w-[36rem]">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8 }} className="flex items-center gap-3 text-subtle">
              <Portico className="size-5 text-accent" />
              <span className="font-display-italic text-[17px]">Bibliotheca</span>
              <span className="h-px w-8 bg-line-strong" />
              <span className="text-[12.5px] first-letter:uppercase">{new Date().toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span>
            </motion.div>
            <motion.h1 initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1.0, ease }}
              className="font-display mt-4 text-[64px] leading-[0.95] md:text-[82px]">
              {greeting}.
            </motion.h1>
            <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1.0, delay: 0.15, ease }}
              className="font-read mt-5 text-[20px] leading-[1.55] text-muted">
              {data.is_empty ? (
                <>La tua biblioteca è costruita, e gli scaffali sono vuoti. Nulla viene inventato: ogni manoscritto lo aggiungi tu, scrivendo, importando o partendo da bozze guidate.</>
              ) : (
                <>
                  Questa è la tua biblioteca.{" "}
                  {last ? <>Sul leggio è rimasto <Link to={docUrl(last.id)} state={{ peek: last }} className="italic text-fg transition-colors hover:text-accent">{last.title}</Link>, aperto {relativeTime(last.opened_at)}.</>
                    : m.inbox > 0 ? <>Nello Scriptorium ci sono scritti in attesa di essere catalogati.</>
                    : <>Ogni collezione è in ordine.</>}
                </>
              )}
            </motion.p>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, delay: 0.3 }} className="mt-7 flex flex-wrap gap-2">
              {data.is_empty ? (
                <>
                  <Button variant="primary" onClick={() => nav("/onboarding")}><Sparkles className="size-3.5" /> Primi passi guidati</Button>
                  <Button onClick={() => nav("/import")}><FileUp className="size-3.5" /> Importa file</Button>
                  <Button onClick={() => openNew()}><Plus className="size-3.5" /> Scrivi un documento</Button>
                </>
              ) : (
                <>
                  {last ? <Button variant="primary" onClick={() => nav(docUrl(last.id), { state: { peek: last } })}><BookOpen className="size-3.5" /> Riprendi la lettura</Button>
                    : <Button variant="primary" onClick={() => openNew()}><Plus className="size-3.5" /> Nuovo documento</Button>}
                  <Button onClick={openCapture}><Feather className="size-3.5" /> Annota un pensiero <Kbd>Ctrl J</Kbd></Button>
                  <Button variant="ghost" onClick={openSearch}><Search className="size-3.5" /> Cerca <Kbd>Ctrl K</Kbd></Button>
                </>
              )}
            </motion.div>
          </div>

          {!data.is_empty && (
            <motion.dl initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.45 }}
              className="pointer-events-auto mt-12 grid max-w-[40rem] grid-cols-3 gap-px overflow-hidden rounded-[3px] border border-line bg-line sm:grid-cols-5">
              {([["Volumi custoditi", String(m.documents), "/library"], ["Opere in corso", String(m.active_projects), "/projects"],
                ["Aggiunti in 7 giorni", newLabel, "/library?view=created"], ["Da catalogare", String(m.inbox), "/inbox"],
                ["Collegamenti", String(m.links), "/graph"]] as const).map(([l, v, to]) => (
                <Link key={l} to={to} className="group bg-bg/80 px-3.5 py-3 backdrop-blur-[2px] transition-colors hover:bg-surface">
                  <dd className="font-display text-[34px] leading-none text-fg tnum transition-colors group-hover:text-accent">
                    {/^\d+$/.test(v) ? <AnimatedNumber value={Number(v)} /> : v}
                  </dd>
                  <dt className="mt-1.5 text-[11.5px] leading-tight text-subtle">{l}</dt>
                </Link>
              ))}
            </motion.dl>
          )}
          <p className="pointer-events-none absolute bottom-5 right-6 hidden max-w-[22rem] text-right text-[11.5px] text-subtle md:block md:right-10">
            Ogni rotolo negli armadi è un documento della sua collezione. Clicca un armadio per entrare.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-[1440px] px-6 md:px-10">
        {/* ---------- The rooms ---------- */}
        <section className="pt-14" aria-labelledby="rooms-title">
          <div className="mb-6 flex items-end justify-between gap-4">
            <h2 id="rooms-title" className="font-display text-[40px] leading-none">Le collezioni</h2>
            <p className="hidden max-w-sm text-right text-[12.5px] text-subtle md:block">Ogni collezione raccoglie alcuni tipi di documento. Tipi, cartelle e file restano quelli di sempre.</p>
          </div>
          <div className="grid gap-px overflow-hidden rounded-[6px] border border-line bg-line sm:grid-cols-2 xl:grid-cols-3">
            {ROOMS.map((r, i) => {
              const docs = r.key === "archive" ? data.recent_modified.slice(0, 3) : (shelves[r.key] ?? []);
              return (
                <motion.div key={r.key} initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-40px" }}
                  transition={{ duration: 0.6, delay: (i % 3) * 0.06, ease }}
                  className="group relative flex min-h-[236px] flex-col bg-surface p-6 transition-colors duration-500 hover:bg-elevated/40">
                  <span className="absolute inset-x-0 top-0 h-[3px] origin-left scale-x-[0.16] transition-transform duration-700 ease-[var(--ease-library)] group-hover:scale-x-100" style={{ background: r.hue }} />
                  <span className="lamp pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-700 group-hover:opacity-100" />
                  <Link to={r.to} className="relative flex items-start justify-between gap-4 after:absolute after:-inset-6 after:content-['']" aria-label={`${r.name}: ${r.plain}, ${counts[r.key]} documenti`}>
                    <div>
                      <div className="text-[12px] text-subtle">{r.plain}</div>
                      <h3 className="font-display mt-1 text-[31px] leading-[1.02]">{r.name}</h3>
                    </div>
                    <div className="font-display text-[42px] leading-none tnum" style={{ color: r.hue }}><AnimatedNumber value={counts[r.key]} /></div>
                  </Link>
                  <p className="relative mt-2 max-w-[32ch] text-[13px] leading-relaxed text-muted">{r.holds}</p>
                  <ul className="relative z-10 mt-auto space-y-1 pt-5">
                    {docs.length ? docs.map((d) => (
                      <li key={d.path} className="min-w-0">
                        <Link to={docUrl(d.id)} state={{ peek: d }} viewTransition onClick={markOpening} className="flex min-w-0 items-center gap-2 text-muted transition-colors hover:text-fg">
                          <span className="h-px w-3 shrink-0" style={{ background: r.hue }} />
                          <span data-vt-title className="truncate font-read text-[14.5px]">{d.title}</span>
                        </Link>
                      </li>
                    )) : <li className="font-read text-[14px] italic text-subtle">Ancora nessun volume.</li>}
                  </ul>
                </motion.div>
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
