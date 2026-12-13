import { useCallback, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { HardDrive, MessageCircle, Moon, Play, ShieldCheck } from "lucide-react";
import { residents, type Agent, type AgentId, type ResidentsSettings } from "../lib/residents";
import { useApi } from "../lib/useApi";
import { useCrumbs } from "../lib/shell";
import { useToast } from "../lib/toast";
import { cn, formatStamp } from "../lib/utils";
import { Badge, Button, Card, Empty, ErrorBox, Loading, PageHeader, Segmented, Select, Spinner } from "../components/ui";
import { JobRow, ResidentPortrait, usePoll } from "../components/Residents";

const TASK_TEXT: Record<string, string> = {
  archive_review: "Rivedi l'archivio", map_connections: "Cerca collegamenti", invent: "Cerca applicazioni dalle idee",
  chronicle: "Scrivi la cronaca di ieri", research_gaps: "Cerca lacune e percorsi di studio", council: "Convoca il Consiglio",
};

export function ResidentsPage() {
  const { id } = useParams();
  const [tab, setTab] = useState<"agents" | "queue" | "settings" | "log">(() => { const t = new URLSearchParams(window.location.search).get("tab"); return t === "queue" || t === "settings" || t === "log" ? t : "agents"; });
  const { data, error, reload } = useApi(residents.overview);
  const busy = !!data && (data.queue.running.length > 0 || Object.keys(data.queue.queued).length > 0);
  usePoll(busy, reload);
  if (id) return <ResidentDetail id={id as AgentId} />;
  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <PageHeader kicker="Gli Alloggi degli Abitanti" title="Chi vive nel castello"
        subtitle="Sei abitanti, un solo modello locale, un compito alla volta. Ogni attività che vedi corrisponde a un compito reale, con i documenti consultati e il risultato."
        actions={<Segmented value={tab} onChange={setTab} options={[
          { value: "agents", label: "Abitanti" }, { value: "queue", label: "Coda" }, { value: "settings", label: "Impostazioni" }, { value: "log", label: "Registro" },
        ]} />} />
      {error && <ErrorBox message={error} />}
      {!data && !error && <Loading />}
      {data && tab === "agents" && (
        <>
          <ModelLine q={data.queue} note={data.note} />
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.agents.map((a) => <AgentCard key={a.id} a={a} onRun={reload} />)}
          </div>
        </>
      )}
      {data && tab === "queue" && <Queue />}
      {data && tab === "settings" && <SettingsPanel initial={data.settings} />}
      {data && tab === "log" && <Log />}
    </div>
  );
}

function ModelLine({ q, note }: { q: { model: { provider: string; model: string; local: boolean } | null; interactive: boolean; quiet_hours: boolean; model_calls_last_hour: number }; note: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[6px] border border-line bg-surface px-4 py-2.5 text-[12.5px] text-muted">
      <span className="flex items-center gap-1.5"><HardDrive className="size-3.5" />
        {q.model ? <>Modello condiviso: <span className="text-fg">{q.model.provider} · {q.model.model}</span>{!q.model.local && <Badge tone="warn">non locale: il lavoro programmato non lo usa</Badge>}</>
          : <>Nessun modello assegnato: gli abitanti lavorano con gli strumenti locali. <Link to="/ai" className="text-accent hover:underline">Configura un modello</Link></>}
      </span>
      {q.quiet_hours && <span className="flex items-center gap-1"><Moon className="size-3.5" /> Ore di quiete</span>}
      <span>{q.model_calls_last_hour} richieste al modello nell'ultima ora</span>
      <span className="basis-full text-subtle">{note}</span>
    </div>
  );
}

function AgentActions({ a, onRun }: { a: Agent; onRun: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const st = a.status;
  const start = async () => {
    setBusy(true);
    try {
      if (a.id === "callimaco") await residents.convene(); else await residents.submit(a.id, a.tasks[0], a.tasks[0] === "chronicle" ? { period: "day" } : {});
      toast({ text: `${a.name} ha un nuovo compito.`, tone: "ok" }); onRun();
    } catch (e) { toast({ text: (e as Error).message, tone: "error" }); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={busy || st.state !== "idle" || a.enabled === false} onClick={start}>
        {busy ? <Spinner /> : <Play className="size-3.5" />} {TASK_TEXT[a.tasks[0]] ?? "Avvia"}</Button>
      <Link to={`/assistant?agent=${a.id === "callimaco" ? "" : a.id}`} className="inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2.5 text-xs text-muted hover:bg-elevated hover:text-fg">
        <MessageCircle className="size-3.5" /> Parla con {a.name}</Link>
    </div>
  );
}

function AgentState({ a }: { a: Agent }) {
  const st = a.status;
  return (
    <div className="rounded-[4px] bg-elevated/50 px-3 py-2 text-[12.5px]">
      <p className={cn("font-medium", st.state === "working" ? "text-accent" : "text-muted")}>{st.state === "working" ? "Al lavoro: " : st.state === "queued" ? "In attesa: " : ""}{st.label}</p>
      {st.detail && <p className="text-subtle">{st.detail}</p>}
      {st.last && st.state === "idle" && <p className="mt-1 line-clamp-2 text-subtle">Ultimo: {st.last.summary ?? st.last.description} ({formatStamp(st.last.finished)})</p>}
    </div>
  );
}

function AgentCard({ a, onRun }: { a: Agent; onRun: () => void }) {
  return (
    <article className={cn("flex flex-col rounded-[6px] border border-line bg-surface p-4", a.enabled === false && "opacity-60")}>
      <div className="flex items-start gap-3">
        <ResidentPortrait id={a.id} size={60} working={a.status.state === "working"} />
        <div className="min-w-0 flex-1">
          <Link to={`/residents/${a.id}`} className="font-display text-[22px] leading-tight hover:underline">{a.name}</Link>
          <p className="text-[12.5px] text-muted">{a.title} · {a.place.label}</p>
        </div>
      </div>
      <p className="mt-3 text-[13px] leading-relaxed text-fg/85">{a.role}.</p>
      <div className="mt-3"><AgentState a={a} /></div>
      <div className="mt-auto pt-3"><AgentActions a={a} onRun={onRun} /></div>
    </article>
  );
}

function ResidentDetail({ id }: { id: AgentId }) {
  const { data, error, reload } = useApi(() => residents.agent(id), [id]);
  useCrumbs([{ label: "Abitanti", to: "/residents" }, { label: data?.name ?? "…" }], [data?.name]);
  const busy = !!data && data.status.state !== "idle";
  usePoll(busy, reload);
  if (error) return <div className="mx-auto max-w-5xl px-8 py-8"><ErrorBox message={error} /></div>;
  if (!data) return <Loading />;
  return (
    <div className="mx-auto max-w-5xl px-8 py-8">
      <div className="flex flex-wrap items-start gap-5">
        <ResidentPortrait id={id} size={104} working={data.status.state === "working"} />
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] text-subtle">{data.title} · lavora in {data.place.label}</p>
          <h1 className="font-display text-[44px] leading-none">{data.name}</h1>
          <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">{data.role}. {data.personality}</p>
          <div className="mt-3 max-w-xl space-y-3"><AgentState a={data} /><AgentActions a={data} onRun={reload} /></div>
        </div>
      </div>
      <div className="mt-8 grid gap-5 lg:grid-cols-[1fr_320px]">
        <Card title="Compiti">
          {data.jobs.length === 0 ? <Empty>Nessun compito ancora.</Empty> : data.jobs.map((j) => <JobRow key={j.id} j={j} onChange={reload} showAgent={false} />)}
        </Card>
        <div className="space-y-5">
          <Card title="Competenze">
            <ul className="list-disc space-y-1 px-4 py-3 pl-8 text-[13px]">{data.skills.map((s) => <li key={s}>{s}</li>)}</ul>
          </Card>
          <Card title={<span className="flex items-center gap-2"><ShieldCheck className="size-4 text-accent" /> Permessi</span>}>
            <ul className="divide-y divide-line text-[13px]">
              {data.permissions.map((p) => (
                <li key={p.key} className="flex items-center justify-between gap-2 px-4 py-2">
                  <span>{p.label}</span>
                  <Badge tone={p.state === "allow" ? "ok" : p.state === "approval" ? "warn" : "danger"}>{p.state_label}</Badge>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Registro">
            <ul className="max-h-72 divide-y divide-line overflow-y-auto text-[12.5px]">
              {data.events.length === 0 && <li className="px-4 py-3 text-subtle">Vuoto.</li>}
              {data.events.map((e) => <li key={e.id} className="px-4 py-1.5"><span className="text-subtle">{formatStamp(e.at)}</span> {e.detail}</li>)}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Queue() {
  const [status, setStatus] = useState("all");
  const { data, error, reload } = useApi(() => residents.jobs({ status: status === "all" ? undefined : status, limit: 200 }), [status]);
  const busy = !!data?.jobs.some((j) => j.status === "running" || j.status === "queued");
  usePoll(busy, useCallback(() => reload(), [reload]));
  return (
    <Card title="Coda dei compiti" action={
      <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-7 text-[12px]" aria-label="Filtra per stato">
        <option value="all">Tutti</option><option value="queued">In coda</option><option value="running">In corso</option>
        <option value="needs_review">Da rivedere</option><option value="completed">Completati</option><option value="failed">Non riusciti</option><option value="cancelled">Annullati</option>
      </Select>}>
      {error && <ErrorBox message={error} />}
      {data && (data.jobs.length === 0 ? <Empty>Nessun compito.</Empty> : data.jobs.filter((j) => !j.parent).map((j) => <JobRow key={j.id} j={j} onChange={reload} />))}
    </Card>
  );
}

function SettingsPanel({ initial }: { initial: ResidentsSettings }) {
  const toast = useToast();
  const [s, setS] = useState(initial);
  const save = async (patch: Partial<ResidentsSettings>) => {
    const next = { ...s, ...patch } as ResidentsSettings;
    setS(next);
    try { setS(await residents.saveSettings(patch)); toast({ text: "Impostazioni salvate.", tone: "ok" }); }
    catch (e) { toast({ text: (e as Error).message, tone: "error" }); }
  };
  const row = (title: string, hint: string, control: React.ReactNode) => (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1"><p className="text-[13.5px]">{title}</p><p className="text-[12px] text-subtle">{hint}</p></div>{control}
    </div>
  );
  const toggle = (v: boolean, on: (v: boolean) => void, label: string) => (
    <input type="checkbox" checked={v} onChange={(e) => on(e.target.checked)} aria-label={label} className="size-4 accent-[var(--accent)]" />
  );
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Quando lavorano">
        <div className="divide-y divide-line">
          {row("Consiglio quotidiano", "Una sola sessione al giorno, riutilizzata: aprire la pagina non la rigenera.",
            <Select value={s.council} onChange={(e) => save({ council: e.target.value as ResidentsSettings["council"] })} className="h-8 text-[12.5px]" aria-label="Consiglio quotidiano">
              <option value="on_open">Alla prima apertura del giorno</option><option value="morning">Al mattino (dalle 7)</option>
              <option value="evening">La sera (dalle 19)</option><option value="manual">Solo su richiesta</option>
            </Select>)}
          {row("Nuovi contenuti", "L'Archivista guarda i documenti appena importati o modificati.", toggle(s.on_import, (v) => save({ on_import: v }), "Nuovi contenuti"))}
          {row("Cronaca settimanale e mensile", "Scritte all'apertura successiva alla fine del periodo.",
            <span className="flex gap-3 text-[12.5px]"><label className="flex items-center gap-1">{toggle(s.weekly_chronicle, (v) => save({ weekly_chronicle: v }), "Settimanale")} settimana</label>
              <label className="flex items-center gap-1">{toggle(s.monthly_chronicle, (v) => save({ monthly_chronicle: v }), "Mensile")} mese</label></span>)}
          {row("Ore di quiete", "Nessuna richiesta al modello programmata in queste ore.",
            <span className="flex items-center gap-1 text-[12.5px]">dalle
              <Select value={s.quiet_hours[0]} onChange={(e) => save({ quiet_hours: [Number(e.target.value), s.quiet_hours[1]] })} className="h-8 text-[12.5px]" aria-label="Inizio">{[...Array(24).keys()].map((h) => <option key={h} value={h}>{h}</option>)}</Select>
              alle <Select value={s.quiet_hours[1]} onChange={(e) => save({ quiet_hours: [s.quiet_hours[0], Number(e.target.value)] })} className="h-8 text-[12.5px]" aria-label="Fine">{[...Array(24).keys()].map((h) => <option key={h} value={h}>{h}</option>)}</Select></span>)}
          {row("Modello nel lavoro programmato", "Solo con un modello locale; mai provider esterni.", toggle(s.use_model_in_background, (v) => save({ use_model_in_background: v }), "Modello nel lavoro programmato"))}
          {row("Modalità silenziosa", "Nessun avviso sul castello; la Bacheca si riempie comunque.", toggle(s.silent, (v) => save({ silent: v }), "Modalità silenziosa"))}
        </div>
      </Card>
      <Card title="Cosa propongono">
        <div className="divide-y divide-line">
          {row("Scoperte al giorno", "Poche e buone.", <Select value={s.max_discoveries} onChange={(e) => save({ max_discoveries: Number(e.target.value) })} className="h-8 text-[12.5px]" aria-label="Scoperte al giorno">{[0, 1, 2, 3, 5].map((n) => <option key={n} value={n}>{n}</option>)}</Select>)}
          {row("Attività suggerite aperte", "Al massimo, contemporaneamente.", <Select value={s.max_quests} onChange={(e) => save({ max_quests: Number(e.target.value) })} className="h-8 text-[12.5px]" aria-label="Attività aperte">{[0, 3, 5, 8].map((n) => <option key={n} value={n}>{n}</option>)}</Select>)}
          {row("Tipi di scoperta", "Collegamenti, riscoperte, opportunità.",
            <span className="flex flex-wrap gap-3 text-[12.5px]">{(["discovery", "rediscovery", "opportunity"] as const).map((k) => (
              <label key={k} className="flex items-center gap-1">{toggle(s.kinds[k], (v) => save({ kinds: { ...s.kinds, [k]: v } }), k)} {{ discovery: "scoperte", rediscovery: "riscoperte", opportunity: "opportunità" }[k]}</label>))}</span>)}
          {row("Abitanti attivi", "Callimaco coordina sempre.",
            <span className="flex flex-wrap gap-3 text-[12.5px]">{Object.entries({ archivist: "Ilaria", cartographer: "Marco", inventor: "Ada", chronicler: "Teodoro", researcher: "Sofia" }).map(([k, n]) => (
              <label key={k} className="flex items-center gap-1">{toggle(s.agents[k] ?? true, (v) => save({ agents: { ...s.agents, [k]: v } }), n)} {n}</label>))}</span>)}
          {row("Torre Personale nelle scoperte", "Di norma gli edifici privati restano fuori da scoperte, attività e giardino.", toggle(s.include_private_tower, (v) => save({ include_private_tower: v }), "Torre Personale"))}
          {row("Richieste al modello all'ora", "Limite per non appesantire il computer.", <Select value={s.max_model_jobs_per_hour} onChange={(e) => save({ max_model_jobs_per_hour: Number(e.target.value) })} className="h-8 text-[12.5px]" aria-label="Richieste all'ora">{[4, 8, 12, 24, 60].map((n) => <option key={n} value={n}>{n}</option>)}</Select>)}
        </div>
      </Card>
    </div>
  );
}

const ACTION_IT: Record<string, string> = {
  "job.queued": "in coda", "job.started": "iniziato", "job.completed": "completato", "job.needs_review": "proposte da rivedere",
  "job.failed": "non riuscito", "job.cancelled": "annullato", "job.retry": "nuovo tentativo", "job.resumed": "ripreso",
  "job.cancel": "annullamento", "notice.posted": "avviso pubblicato", "quest.posted": "attività suggerita",
  "board.accept": "accettato", "board.reject": "rifiutato", "board.archive": "archiviato", "board.deepen": "approfondimento",
  "board.to_quest": "reso attività", "board.link_project": "collegato a un progetto", "board.done": "fatto", "board.seen": "letto",
  "board.reopen": "riaperto", "settings.update": "impostazioni", "chronicle.archive": "cronaca archiviata",
};

function Log() {
  const { data, error } = useApi(() => residents.log(500));
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading />;
  return (
    <Card title="Registro degli abitanti e delle tue decisioni">
      <p className="border-b border-line px-4 py-2 text-[12px] text-subtle">Il registro contiene azioni e titoli, mai il testo dei documenti o dei prompt.</p>
      <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto text-[12.5px]">
        {data.events.map((e) => (
          <li key={e.id} className="flex flex-wrap gap-x-3 px-4 py-1.5">
            <span className="tnum text-subtle">{formatStamp(e.at)}</span>
            <span className="font-medium">{e.actor === "owner" ? "Tu" : { callimaco: "Callimaco", archivist: "Ilaria", cartographer: "Marco", inventor: "Ada", chronicler: "Teodoro", researcher: "Sofia" }[e.actor] ?? e.actor}</span>
            <span className="text-muted">{ACTION_IT[e.action] ?? e.action}</span>
            <span className="min-w-0 flex-1 truncate">{e.detail}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
