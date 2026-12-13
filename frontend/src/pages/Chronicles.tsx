import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Archive, Download, Feather, Printer } from "lucide-react";
import { docUrl } from "../lib/api";
import { residents, type ChronicleData, type Report } from "../lib/residents";
import { dataChanged, useApi } from "../lib/useApi";
import { useToast } from "../lib/toast";
import { cn, formatStamp, todayISO } from "../lib/utils";
import { Button, Empty, ErrorBox, Input, Loading, PageHeader, Segmented, Spinner } from "../components/ui";
import { DocChips, ResidentPortrait, usePoll } from "../components/Residents";

const KIND: Record<string, string> = { chronicle_day: "Giorno", chronicle_week: "Settimana", chronicle_month: "Mese" };

export function ChroniclesPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const { data, error, reload } = useApi(residents.chronicles);
  const [filter, setFilter] = useState<"all" | "chronicle_day" | "chronicle_week" | "chronicle_month">("all");
  const [period, setPeriod] = useState<"day" | "week" | "month">("day");
  const [date, setDate] = useState(todayISO());
  const [pending, setPending] = useState<string | null>(null);
  const selected = params.get("r") ?? data?.reports[0]?.id ?? null;
  usePoll(!!pending, async () => {
    const j = await residents.job(pending!);
    if (!["queued", "running"].includes(j.status)) {
      setPending(null); await reload();
      if (j.result?.report) setParams({ r: j.result.report }, { replace: true });
      if (j.status === "failed") toast({ text: j.error ?? "Cronaca non riuscita.", tone: "error" });
    }
  }, 1500);
  const write = async () => {
    try {
      const j = await residents.writeChronicle(period, date, true);
      setPending(j.id);
    } catch (e) { toast({ text: (e as Error).message, tone: "error" }); }
  };
  const reports = (data?.reports ?? []).filter((r) => filter === "all" || r.kind === filter);
  return (
    <div className="mx-auto max-w-6xl px-8 py-8 print:max-w-none print:p-0">
      <div className="print:hidden">
        <PageHeader kicker="La Sala delle Cronache" title="Le cronache del castello"
          subtitle="Teodoro scrive solo ciò che è registrato nell'archivio: documenti creati e modificati, decisioni, eventi, collegamenti. Nessun evento inventato." />
        <div className="mb-6 flex flex-wrap items-end gap-3 rounded-[6px] border border-line bg-surface px-4 py-3">
          <ResidentPortrait id="chronicler" size={40} />
          <div className="text-[13px]"><p className="font-medium">Chiedi una cronaca a Teodoro</p><p className="text-[12px] text-subtle">Del giorno, della settimana o del mese che contiene la data.</p></div>
          <Segmented value={period} onChange={setPeriod} options={[{ value: "day", label: "Giorno" }, { value: "week", label: "Settimana" }, { value: "month", label: "Mese" }]} />
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-40" aria-label="Data" />
          <Button variant="primary" onClick={write} disabled={!!pending}>{pending ? <Spinner /> : <Feather className="size-3.5" />} Scrivi la cronaca</Button>
        </div>
      </div>
      {error && <ErrorBox message={error} />}
      {!data && !error && <Loading />}
      {data && (
        <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)] print:block">
          <aside className="print:hidden">
            <Segmented value={filter} onChange={setFilter} className="mb-3" options={[{ value: "all", label: "Tutte" }, { value: "chronicle_day", label: "G" }, { value: "chronicle_week", label: "S" }, { value: "chronicle_month", label: "M" }]} />
            {reports.length === 0 && <p className="text-[12.5px] text-subtle">Ancora nessuna cronaca.</p>}
            <ul className="space-y-1">
              {reports.map((r) => (
                <li key={r.id}>
                  <button onClick={() => setParams({ r: r.id })} className={cn("w-full cursor-pointer rounded-[5px] px-3 py-2 text-left text-[13px]", r.id === selected ? "bg-elevated" : "hover:bg-elevated/50")}>
                    <span className="block truncate">{r.title.replace("Cronaca · ", "")}</span>
                    <span className="text-[11px] text-subtle">{KIND[r.kind]}{r.archived_doc ? " · nella biblioteca" : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          {selected ? <Chronicle id={selected} onArchived={reload} /> : <Empty>Scegli o scrivi una cronaca.</Empty>}
        </div>
      )}
    </div>
  );
}

function Chronicle({ id, onArchived }: { id: string; onArchived: () => void }) {
  const toast = useToast();
  const { data: rep, error, reload } = useApi<Report<ChronicleData>>(() => residents.chronicle(id), [id]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [id]);
  if (error) return <ErrorBox message={error} />;
  if (!rep) return <Loading />;
  const d = rep.data;
  const archive = async () => {
    setBusy(true);
    try { const doc = await residents.archiveChronicle(rep.id); toast({ text: `Archiviata nella biblioteca: ${doc.title}`, tone: "ok" }); dataChanged(); reload(); onArchived(); }
    catch (e) { toast({ text: (e as Error).message, tone: "error" }); } finally { setBusy(false); }
  };
  return (
    <article className="parchment rounded-[4px] border border-line px-8 py-7 print:border-0 print:px-0">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] text-subtle">{d.start === d.end ? d.start : `${d.start} → ${d.end}`} · scritta il {formatStamp(rep.created)}</p>
          <h2 className="font-display text-[34px] leading-tight">{rep.title}</h2>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <a href={residents.chronicleMarkdownUrl(rep.id)} className="inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-line bg-surface px-2.5 text-xs hover:border-line-strong"><Download className="size-3.5" /> Markdown</a>
          <Button size="sm" onClick={() => window.print()}><Printer className="size-3.5" /> PDF</Button>
          {rep.archived_doc
            ? <Link to={docUrl(rep.archived_doc)} className="inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2.5 text-xs text-accent hover:underline"><Archive className="size-3.5" /> Nella biblioteca</Link>
            : <Button size="sm" disabled={busy || d.empty} onClick={archive} title="Salva la cronaca come documento (segnato come interpretazione AI)">{busy ? <Spinner /> : <Archive className="size-3.5" />} Archivia</Button>}
        </div>
      </header>
      {d.empty && <p className="mt-6 font-read text-[17px] text-muted">Nessun evento registrato nell'archivio per questo periodo.</p>}
      {d.narrative && (
        <section className="mt-6">
          <p className="text-[11.5px] text-subtle">Racconto scritto da {d.model ?? "il modello locale"} usando solo i fatti elencati sotto.</p>
          <p className="mt-2 whitespace-pre-line font-read text-[17px] leading-[1.7]">{d.narrative.replace(/\[(\d+(?:\s*[,;]\s*\d+)*)\]/g, (_m, n) => `[${n}]`)}</p>
        </section>
      )}
      {!d.empty && (
        <section className="mt-6">
          <h3 className="font-display text-[21px]">Fatti registrati</h3>
          <ol className="mt-2 space-y-3">
            {d.facts.map((f) => (
              <li key={f.n} className="grid grid-cols-[2rem_1fr] gap-2 text-[14px]">
                <span className="tnum text-subtle">{f.n}.</span>
                <div><p>{f.text}</p><div className="mt-1 print:hidden"><DocChips docs={f.documents} /></div></div>
              </li>
            ))}
          </ol>
          {!d.narrative && d.model_note && <p className="mt-5 text-[12px] text-subtle print:hidden">{d.model_note}</p>}
        </section>
      )}
    </article>
  );
}
