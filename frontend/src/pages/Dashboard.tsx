import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, FileUp, History, Inbox, Plus, Search, Sparkles, Star } from "lucide-react";
import { api, docUrl, type DocSummary } from "../lib/api";
import { label } from "../lib/i18n";
import { useShell } from "../lib/shell";
import { TypeIcon, typeStyle } from "../lib/types";
import { useApi, useDataChanged } from "../lib/useApi";
import { relativeTime, stampAgo } from "../lib/utils";
import { QuickCapture } from "../components/QuickCapture";
import { Button, Card, DocRow, Empty, Kbd, Loading, PriorityBadge, ProgressBar, Segmented, StatusBadge } from "../components/ui";

function Metric({ label: l, value, to, hint }: { label: string; value: number | string; to?: string; hint?: string }) {
  const inner = (
    <div className="rounded-lg border border-line bg-surface px-4 py-3 transition-colors hover:border-line-strong" title={hint}>
      <div className="text-[22px] font-semibold tabular-nums tracking-tight">{value}</div>
      <div className="text-[12px] text-muted">{l}</div>
    </div>
  );
  return to ? <Link to={to}>{inner}</Link> : inner;
}

function MiniList({ docs, empty }: { docs: DocSummary[]; empty: string }) {
  return docs.length ? <>{docs.map((d) => <DocRow key={d.path} doc={d} />)}</> : <Empty>{empty}</Empty>;
}

export function Dashboard() {
  const { openNew, openSearch } = useShell();
  const nav = useNavigate();
  const { data, reload } = useApi(api.dashboard);
  useDataChanged(useCallback(() => { reload(); }, [reload]));
  const [recentTab, setRecentTab] = useState<"modified" | "created">("modified");
  if (!data) return <Loading />;
  const m = data.metrics;
  const totalTyped = data.by_type.reduce((a, b) => a + b.n, 0) || 1;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Buongiorno" : hour < 18 ? "Buon pomeriggio" : "Buonasera";

  return (
    <div className="mx-auto max-w-[1300px] px-8 py-8 animate-in space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[12px] uppercase tracking-wider text-subtle">{new Date().toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="mt-1 text-[26px] font-semibold tracking-tight">{greeting}.</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={openSearch}><Search className="size-3.5" /> Cerca <Kbd>Ctrl K</Kbd></Button>
          <Button onClick={() => nav("/import")}><FileUp className="size-3.5" /> Importa</Button>
          <Button variant="primary" onClick={() => openNew()}><Plus className="size-3.5" /> Nuovo documento</Button>
        </div>
      </div>

      {data.is_empty && (
        <div className="rounded-lg border border-line bg-surface p-6">
          <h2 className="text-[15px] font-semibold">La tua vault è pronta, e vuota.</h2>
          <p className="mt-1 max-w-2xl text-[13px] text-muted">SECOND SELF non crea contenuti personali da solo. Puoi partire da bozze guidate (da confermare), importare i tuoi file o scrivere il primo documento.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => nav("/onboarding")}><Sparkles className="size-3.5" /> Primi passi guidati</Button>
            <Button onClick={() => nav("/import")}><FileUp className="size-3.5" /> Importa file</Button>
            <Button onClick={() => openNew()}><Plus className="size-3.5" /> Scrivi un documento</Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Metric label="Documenti" value={m.documents} to="/library" />
        <Metric label="Progetti attivi" value={m.active_projects} to="/projects" />
        <Metric label="Inbox da elaborare" value={m.inbox} to="/inbox" />
        <Metric label="Collegamenti" value={m.links} to="/graph" />
        <Metric label="Preferiti" value={m.favorites} to="/favorites" />
        <Metric label="Da verificare" value={m.unverified} hint="Documenti con certezza “Da verificare” o “Interpretazione AI”" />
      </div>

      <Card title="Cattura rapida" action={<Link to="/inbox" className="flex items-center gap-1 text-[12px] text-subtle hover:text-fg"><Inbox className="size-3.5" /> Inbox</Link>}>
        <div className="p-4"><QuickCapture /></div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Riprendi da dove eri rimasto">
            {data.continue.length ? (
              <div className="grid gap-px bg-line sm:grid-cols-2">
                {data.continue.map((d) => (
                  <Link key={d.path} to={docUrl(d.id)} className="flex items-center gap-3 bg-surface px-4 py-3 hover:bg-elevated/60">
                    <TypeIcon type={d.type} />
                    <div className="min-w-0 flex-1"><div className="truncate text-[13px] font-medium">{d.title}</div><div className="text-[11px] text-subtle">aperto {relativeTime(d.opened_at)}</div></div>
                  </Link>
                ))}
              </div>
            ) : <Empty>I documenti e i progetti che apri compariranno qui (cronologia locale di questo computer).</Empty>}
          </Card>

          <Card title="Progetti attivi" action={<Link to="/projects" className="text-[12px] text-subtle hover:text-fg">Tutti →</Link>}>
            {data.active_projects.length ? data.active_projects.map((p) => (
              <Link key={p.path} to={docUrl(p.id)} className="flex items-center gap-4 border-b border-line px-4 py-3 last:border-0 hover:bg-elevated/60">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2"><span className="truncate text-[13px] font-medium">{p.title}</span><PriorityBadge value={p.priority} /></div>
                  <ProgressBar value={p.progress} className="mt-2" />
                </div>
                <span className="w-24 text-right text-[11px] text-subtle tabular-nums">{p.tasks_total ? `${p.tasks_done}/${p.tasks_total} · ${p.progress}%` : "nessuna attività"}</span>
              </Link>
            )) : <Empty>Nessun progetto con stato “Attivo”.</Empty>}
            {data.projects_to_review.length > 0 && (
              <div className="border-t border-line bg-warn/5 px-4 py-2.5 text-[12px] text-warn">
                {data.projects_to_review.length} progetti con stato “Da confermare”: {data.projects_to_review.map((p, i) => <span key={p.id}>{i ? ", " : ""}<Link to={docUrl(p.id)} className="underline">{p.title}</Link></span>)}
              </div>
            )}
          </Card>

          <Card title="Documenti recenti" action={<Segmented value={recentTab} onChange={setRecentTab} options={[{ value: "modified", label: "Modificati" }, { value: "created", label: "Creati" }]} />}>
            <MiniList docs={recentTab === "modified" ? data.recent_modified : data.recent_created} empty="Nessun documento ancora." />
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="La tua conoscenza">
            {data.by_type.length ? (
              <div className="space-y-2 p-4">
                <div className="flex h-2 overflow-hidden rounded-full bg-elevated">
                  {data.by_type.map((t) => <div key={t.type ?? "-"} style={{ width: `${(t.n / totalTyped) * 100}%`, background: typeStyle(t.type).hue }} title={`${label.type(t.type)}: ${t.n}`} />)}
                </div>
                {data.by_type.map((t) => (
                  <Link key={t.type ?? "-"} to={`/library?view=type&type=${t.type ?? ""}`} className="flex items-center gap-2 rounded px-1 py-0.5 text-[13px] hover:bg-elevated/60">
                    <TypeIcon type={t.type} size="sm" /><span className="flex-1">{label.type(t.type)}</span><span className="tabular-nums text-subtle">{t.n}</span>
                  </Link>
                ))}
                <div className="pt-1 text-[11px] text-subtle">{m.words.toLocaleString("it-IT")} parole · {m.identity_aspects_covered}/{m.identity_aspects_total} aspetti dell'identità documentati</div>
              </div>
            ) : <Empty>Ancora nessun documento.</Empty>}
          </Card>

          <Card title="Preferiti" action={<Link to="/favorites" className="text-[12px] text-subtle hover:text-fg"><Star className="size-3.5" /></Link>}>
            {data.favorites.length ? data.favorites.map((d) => (
              <Link key={d.path} to={docUrl(d.id)} className="flex items-center gap-2 border-b border-line px-4 py-2 text-[13px] last:border-0 hover:bg-elevated/60">
                <TypeIcon type={d.type} size="sm" /><span className="truncate">{d.title}</span>
              </Link>
            )) : <Empty>Usa la stella in un documento per tenerlo qui.</Empty>}
          </Card>

          <Card title={`Inbox · ${m.inbox}`} action={<Link to="/inbox" className="text-[12px] text-subtle hover:text-fg">Elabora →</Link>}>
            {data.inbox.length ? data.inbox.map((d) => (
              <Link key={d.path} to={`/inbox?item=${encodeURIComponent(d.id)}`} className="flex items-center gap-2 border-b border-line px-4 py-2 text-[13px] last:border-0 hover:bg-elevated/60">
                <span className="flex-1 truncate">{d.title}</span><StatusBadge value={d.inbox_status} />
              </Link>
            )) : <Empty>Niente da elaborare.</Empty>}
          </Card>

          <Card title="Attività recente">
            {data.activity.length ? data.activity.map((a) => (
              <div key={a.key} className="flex items-start gap-2 border-b border-line px-4 py-2 text-[12px] last:border-0">
                <History className="mt-0.5 size-3 shrink-0 text-subtle" />
                <div className="min-w-0 flex-1">
                  {a.doc && !a.doc.archived ? <Link to={docUrl(a.doc.id)} className="font-medium hover:text-accent">{a.doc.title}</Link> : <span className="font-medium">{a.title ?? a.doc_id}</span>}
                  <span className="text-muted"> {label.action(a.action)}</span>
                  <div className="text-[11px] text-subtle">{stampAgo(a.at)} · {a.device}</div>
                </div>
                {a.doc && <ArrowRight className="mt-0.5 size-3 shrink-0 text-subtle opacity-0" />}
              </div>
            )) : <Empty>Nessuna attività registrata.</Empty>}
          </Card>
        </div>
      </div>
    </div>
  );
}
