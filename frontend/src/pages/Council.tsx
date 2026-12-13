import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, ScrollText, Users } from "lucide-react";
import { residents, STATUS_LABEL, type AgentId, type CouncilData, type Job, type Notice, type Report } from "../lib/residents";
import { hasWebGL, useDark } from "../lib/webgl";
import { useApi } from "../lib/useApi";
import { useToast } from "../lib/toast";
import { cn, formatDate, formatStamp } from "../lib/utils";
import { Badge, Button, Card, Empty, ErrorBox, Loading, PageHeader, Select, Spinner } from "../components/ui";
import { DocChips, NoticeCard, ResidentPortrait, usePoll } from "../components/Residents";

const Council3D = lazy(() => import("../three/Council3D"));

export function CouncilPage() {
  const toast = useToast();
  const [report, setReport] = useState<Report<CouncilData> | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [mode, setMode] = useState<string>("on_open");
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [period, setPeriod] = useState<string>("");
  const [speaking, setSpeaking] = useState<AgentId | null>(null);
  const webgl = useMemo(() => hasWebGL(), []);
  const dark = useDark();
  const { data: past } = useApi(residents.councils);

  const load = useCallback(async () => {
    try {
      if (period) { setReport(await residents.council(period)); setJob(null); }
      else {
        const t = await residents.councilToday();
        setReport(t.report); setJob(t.job ? await residents.job(t.job.id) : null); setMode(t.mode);
      }
      setErr(null);
    } catch (e) { setErr((e as Error).message); } finally { setLoaded(true); }
  }, [period]);
  useEffect(() => {
    // the first opening of the day convenes the Council once (if so configured); afterwards it is only read
    residents.councilOpen().catch(() => null).then(load);
  }, [load]);
  usePoll(!!job && !report, load, 2000);

  const convene = async () => {
    try { setJob(await residents.convene()); toast({ text: "Callimaco ha convocato il Consiglio.", tone: "ok" }); }
    catch (e) { toast({ text: (e as Error).message, tone: "error" }); }
  };
  const data = report?.data;
  const present = (data?.contributions ?? []).map((c) => c.agent);
  const current = data?.contributions.find((c) => c.agent === speaking) ?? null;

  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <PageHeader kicker="La Sala del Consiglio" title="Il Consiglio quotidiano"
        subtitle="Ogni abitante porta il risultato del suo lavoro sui tuoi documenti; Callimaco lo raccoglie. Una sessione al giorno, conservata."
        actions={
          <div className="flex items-center gap-2">
            {(past?.reports.length ?? 0) > 0 && (
              <Select value={period} onChange={(e) => setPeriod(e.target.value)} className="h-8 text-[12.5px]" aria-label="Sessione">
                <option value="">Oggi</option>
                {past!.reports.map((r) => <option key={r.id} value={r.period}>{formatDate(r.period)}</option>)}
              </Select>
            )}
            {!period && !report && !job && <Button variant="primary" onClick={convene}><Users className="size-3.5" /> Convoca il Consiglio</Button>}
          </div>
        } />
      {err && <ErrorBox message={err} />}
      {!loaded && <Loading />}
      {loaded && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <div className="h-[380px] overflow-hidden rounded-[6px] border border-line bg-deep/40">
              {webgl ? (
                <Suspense fallback={<Loading label="Preparo la sala…" />}>
                  <Council3D speaking={speaking ?? (job && !report ? job.agent : null)} present={present.length ? present : (job ? ["archivist", "cartographer", "inventor", "chronicler", "researcher"] : [])}
                    onPick={(id) => setSpeaking(id)} dark={dark} />
                </Suspense>
              ) : (
                <div className="flex h-full flex-wrap content-center items-center justify-center gap-4 p-6">
                  {(["callimaco", ...present] as AgentId[]).map((id) => (
                    <button key={id} onClick={() => setSpeaking(id)} className={cn("cursor-pointer rounded-full p-1", speaking === id && "ring-2 ring-accent")}>
                      <ResidentPortrait id={id} size={64} />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <p className="text-[12px] text-subtle">Clicca un abitante per leggere il suo contributo. Gli abitanti lavorano solo mentre SELF CASTLE è aperto.</p>
          </div>

          <div className="space-y-4">
            {job && !report && <Progress job={job} />}
            {!report && !job && (
              <Empty icon={<ScrollText className="size-6" />}>
                {mode === "manual" ? "Il Consiglio si riunisce solo quando lo convochi." : mode === "on_open" ? "Il Consiglio di oggi non è ancora stato preparato." : `Il Consiglio si riunirà ${mode === "morning" ? "al mattino" : "la sera"}; puoi convocarlo subito.`}
              </Empty>
            )}
            {report && data && (
              <>
                <section className="parchment rounded-[4px] border border-line p-5">
                  <p className="text-[12px] text-subtle">{report.title} · {formatStamp(report.created)}</p>
                  <h2 className="mt-1 font-display text-[26px] leading-tight">{data.message}</h2>
                  {data.intro ? <p className="mt-3 font-read text-[16px] leading-relaxed">{data.intro.replace(/\[(\d+)\]/g, "")}</p>
                    : <p className="mt-3 text-[13px] text-muted">{data.model_note ?? "Sintesi composta dai contributi qui sotto."}</p>}
                  {data.model && <p className="mt-2 text-[11.5px] text-subtle">Sintesi scritta da {data.model} a partire dai contributi.</p>}
                </section>
                {current ? <Contribution c={current} onClose={() => setSpeaking(null)} /> : (
                  <Card title="Contributi">
                    <ul className="divide-y divide-line">
                      {data.contributions.map((c) => (
                        <li key={c.agent}>
                          <button className="flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left hover:bg-elevated/40" onClick={() => setSpeaking(c.agent)}>
                            <ResidentPortrait id={c.agent} size={36} />
                            <span className="min-w-0 flex-1">
                              <span className="text-[13px] font-medium">{c.name}</span> <span className="text-[12px] text-subtle">{c.title}</span>
                              <span className="block text-[13px] text-muted">{c.summary}</span>
                            </span>
                            {c.status === "failed" && <Badge tone="danger">{STATUS_LABEL[c.status]}</Badge>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}
                <Findings ids={[...data.discoveries, ...data.quests]} />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Progress({ job }: { job: Job }) {
  const { data } = useApi(() => residents.job(job.id), [job.id, job.progress?.at]);
  return (
    <Card title={<span className="flex items-center gap-2"><Loader2 className="size-4 animate-spin text-accent" /> Il Consiglio è riunito</span>}>
      <div className="space-y-2 px-4 py-3 text-[13px]">
        <p className="text-muted">{job.progress?.text ?? "In attesa del proprio turno nella coda…"}</p>
        {data?.children?.map((ch) => (
          <p key={ch.id} className="flex items-center gap-2 text-[12.5px]">
            {ch.status === "running" ? <Spinner /> : <span className="size-2 rounded-full bg-[var(--ok,#5a8a5a)]" />}
            <span className="font-medium">{ch.description}</span><span className="text-subtle">{ch.result?.summary ?? STATUS_LABEL[ch.status]}</span>
          </p>
        ))}
      </div>
    </Card>
  );
}

function Contribution({ c, onClose }: { c: CouncilData["contributions"][number]; onClose: () => void }) {
  return (
    <Card title={<span className="flex items-center gap-2"><ResidentPortrait id={c.agent} size={28} /> {c.name}</span>}
      action={<button onClick={onClose} className="cursor-pointer text-[12.5px] text-subtle hover:text-fg">Tutti i contributi</button>}>
      <div className="space-y-3 px-4 py-3 text-[13px]">
        <p>{c.summary}</p>
        {c.highlights.map((h) => (
          <div key={h.section}>
            <p className="text-[12px] font-medium text-muted">{h.section}</p>
            <ul className="mt-1 space-y-1.5">
              {h.items.map((it, i) => <li key={i}><span>{it.title}</span> <span className="text-subtle">{it.why}</span><div className="mt-1"><DocChips docs={it.documents} max={3} /></div></li>)}
            </ul>
          </div>
        ))}
        <p className="text-[11.5px] text-subtle">{c.model ? `Con il modello ${c.model}.` : c.model_note ?? "Solo strumenti locali."}
          {" "}<Link to={`/residents/${c.agent}`} className="text-accent hover:underline">Vedi il compito</Link>
          {c.report && <> · <Link to={`/chronicles?r=${c.report}`} className="text-accent hover:underline">Leggi la cronaca</Link></>}</p>
      </div>
    </Card>
  );
}

function Findings({ ids }: { ids: string[] }) {
  const { data, reload } = useApi(() => Promise.all(ids.map((id) => residents.notice(id).catch(() => null))), [ids.join(",")]);
  const items = (data ?? []).filter(Boolean) as Notice[];
  if (!ids.length) return <p className="text-[12.5px] text-subtle">Nessuna nuova scoperta oggi: meglio poche e buone.</p>;
  return (
    <div className="space-y-2">
      <h3 className="font-display text-[20px]">Scoperte e attività di oggi</h3>
      {items.map((n) => <NoticeCard key={n.id} n={n} onChange={reload} />)}
    </div>
  );
}
