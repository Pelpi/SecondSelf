import { useCallback } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Plus } from "lucide-react";
import { api } from "../lib/api";
import { t } from "../lib/i18n";
import { useApi, useDataChanged } from "../lib/useApi";
import { useShell } from "../lib/shell";
import { QuickCapture } from "../components/QuickCapture";
import { Button, Card, DocRow, Empty, ErrorBox, PageHeader, Spinner } from "../components/ui";

function Metric({ label: l, value, hint, to }: { label: string; value: number | string; hint?: string; to?: string }) {
  const inner = (
    <div className="rounded-lg border border-line bg-surface px-4 py-3 h-full hover:border-line-strong transition-colors">
      <div className="text-[11px] uppercase tracking-wider text-subtle">{l}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-subtle">{hint}</div>}
    </div>
  );
  return to ? <Link to={to}>{inner}</Link> : inner;
}

export function Dashboard() {
  const { data, error, reload } = useApi(api.dashboard);
  const { openNew } = useShell();
  useDataChanged(useCallback(() => { reload(); }, [reload]));
  const today = new Date().toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="mx-auto max-w-6xl px-8 py-8 animate-in">
      <PageHeader
        title="Dashboard"
        subtitle={<span className="capitalize">{today}</span>}
        actions={<Button onClick={() => openNew()}><Plus className="size-3.5" /> {t().common.new}</Button>}
      />
      <QuickCapture />
      {error && <div className="mt-4"><ErrorBox message={error} /></div>}
      {!data ? <div className="py-16 flex justify-center"><Spinner /></div> : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-8">
            <Metric label="Documenti" value={data.metrics.documents} hint={`${data.metrics.words.toLocaleString("it-IT")} parole`} to="/knowledge" />
            <Metric label="Progetti attivi" value={data.metrics.active_projects} hint={`su ${data.metrics.projects} totali`} to="/projects" />
            <Metric label="Idee" value={data.metrics.ideas} to="/ideas" />
            <Metric label="Competenze" value={data.metrics.skills} />
            <Metric label="Persone" value={data.metrics.people} to="/relationships" />
            <Metric label="Collegamenti" value={data.metrics.links} hint="tra documenti" />
            <Metric label="Inbox" value={data.metrics.inbox} hint="da elaborare" to="/inbox" />
            <Metric label="Da verificare" value={data.metrics.unverified} hint="non confermati" />
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2 space-y-4">
              <Card title="Progetti attivi" action={<Link to="/projects" className="text-[12px] text-subtle hover:text-fg">Tutti</Link>}>
                {data.active_projects.length ? data.active_projects.map((d) => <DocRow key={d.path} doc={d} />) : (
                  <Empty>Nessun progetto confermato come attivo.</Empty>
                )}
                {data.projects_to_review.length > 0 && (
                  <div className="border-t border-line">
                    <div className="px-4 pt-3 pb-1 text-[11px] uppercase tracking-wider text-warn">Stato da confermare</div>
                    {data.projects_to_review.map((d) => <DocRow key={d.path} doc={d} />)}
                  </div>
                )}
              </Card>
              <Card title="Modificati di recente">
                {data.recent.length ? data.recent.map((d) => <DocRow key={d.path} doc={d} showSection />) : <Empty />}
              </Card>
            </div>
            <div className="space-y-4">
              <Card title="Profilo identitario" action={<Link to="/identity" className="text-[12px] text-subtle hover:text-fg">Apri</Link>}>
                <div className="px-4 py-3">
                  <div className="flex items-baseline justify-between text-[13px]">
                    <span className="text-muted">Aspetti documentati</span>
                    <span className="tabular-nums font-medium">{data.metrics.identity_aspects_covered} / {data.metrics.identity_aspects_total}</span>
                  </div>
                  <div className="mt-2 h-1.5 rounded-full bg-elevated overflow-hidden">
                    <div className="h-full bg-accent transition-all" style={{ width: `${(100 * data.metrics.identity_aspects_covered) / data.metrics.identity_aspects_total}%` }} />
                  </div>
                </div>
              </Card>
              <Card title="Inbox" action={<Link to="/inbox" className="text-[12px] text-subtle hover:text-fg">Apri</Link>}>
                {data.inbox.length ? data.inbox.map((d) => (
                  <Link key={d.path} to={`/doc/${encodeURIComponent(d.id)}`} className="block border-b border-line last:border-0 px-4 py-2 text-[13px] hover:bg-elevated/60 truncate">{d.title}</Link>
                )) : <Empty>Inbox vuota.</Empty>}
              </Card>
              <Card title="Obiettivi e milestone">
                {data.goals.length ? data.goals.map((d) => <DocRow key={d.path} doc={d} />) : (
                  <Empty>
                    Nessun obiettivo registrato.{" "}
                    <button className="text-accent cursor-pointer" onClick={() => openNew({ type: "goal" })}>Aggiungine uno</button>
                  </Empty>
                )}
              </Card>
              <Card title="Connessioni recenti">
                {data.recent_connections.length ? data.recent_connections.map((c, i) => (
                  <div key={i} className="flex items-center gap-1.5 border-b border-line last:border-0 px-4 py-2 text-[12px]">
                    <Link className="truncate hover:text-accent" to={`/doc/${encodeURIComponent(c.src_id)}`}>{c.src_title}</Link>
                    <ArrowRight className="size-3 shrink-0 text-subtle" />
                    <Link className="truncate hover:text-accent" to={`/doc/${encodeURIComponent(c.dst_id)}`}>{c.dst_title}</Link>
                    <span className="ml-auto shrink-0 text-[10px] text-subtle">{t().rel[c.rel] ?? c.rel}</span>
                  </div>
                )) : <Empty>Nessun collegamento.</Empty>}
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
