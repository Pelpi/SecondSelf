import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, FolderKanban, Link2, Plus } from "lucide-react";
import { api, docUrl, type DocSummary } from "../lib/api";
import { label } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { useShell } from "../lib/shell";
import { TypeIcon } from "../lib/types";
import { useApi, useDataChanged } from "../lib/useApi";
import { cn, daysUntil, formatDate } from "../lib/utils";
import { Badge, Button, Card, Empty, Loading, PageHeader, PriorityBadge, ProgressBar, Segmented, StatusBadge } from "../components/ui";

const ORDER = ["active", "planning", "idea", "on_hold", "unknown", "completed", "abandoned", "archived"];

function Due({ d, status }: { d: string | null; status: string | null }) {
  const n = daysUntil(d);
  if (n === null) return null;
  if (status === "completed") return <span className="text-[11px] text-subtle">{formatDate(d)}</span>;
  return <Badge tone={n < 0 ? "danger" : n <= 7 ? "warn" : "neutral"}><CalendarClock className="size-3" />{n < 0 ? `scaduto da ${-n} g` : n === 0 ? "oggi" : n <= 30 ? `tra ${n} g` : formatDate(d)}</Badge>;
}

function ProjectCard({ p, links }: { p: DocSummary; links: number }) {
  return (
    <Link to={docUrl(p.id)} className={cn("group flex flex-col rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong", !!p.archived && "opacity-60")}>
      <div className="flex items-start gap-2.5">
        <TypeIcon type="project" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium group-hover:text-accent">{p.title}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5"><StatusBadge value={p.status} /><PriorityBadge value={p.priority} /><Due d={p.target_date} status={p.status} /></div>
        </div>
      </div>
      <p className="mt-3 line-clamp-2 min-h-[2.6em] text-[12px] text-muted">{p.excerpt || "—"}</p>
      <div className="mt-3 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-subtle">
          <span>{p.tasks_total ? `${p.tasks_done}/${p.tasks_total} attività` : "nessuna attività"}</span>
          <span className="flex items-center gap-2">{links > 0 && <span className="flex items-center gap-0.5"><Link2 className="size-3" />{links}</span>}<span className="tabular-nums">{p.tasks_total ? `${p.progress}%` : ""}</span></span>
        </div>
        <ProgressBar value={p.progress} />
      </div>
    </Link>
  );
}

export function Projects() {
  const meta = useMeta();
  const { openNew } = useShell();
  const { data, reload } = useApi(api.projects);
  const { data: graph, reload: reloadGraph } = useApi(() => api.graph(true));
  useDataChanged(useCallback(() => { reload(); reloadGraph(); }, [reload, reloadGraph]));
  const [filter, setFilter] = useState<string>("open");

  const linkCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of graph?.edges ?? []) { m.set(e.source, (m.get(e.source) ?? 0) + 1); m.set(e.target, (m.get(e.target) ?? 0) + 1); }
    return m;
  }, [graph]);

  if (!data) return <Loading />;
  const items = data.items;
  const visible = items.filter((p) =>
    filter === "all" ? true : filter === "archived" ? !!p.archived || p.status === "archived"
      : filter === "open" ? !p.archived && !["completed", "abandoned", "archived"].includes(p.status ?? "")
      : !p.archived && p.status === filter);
  visible.sort((a, b) => ORDER.indexOf(a.status ?? "unknown") - ORDER.indexOf(b.status ?? "unknown") || (b.updated ?? "").localeCompare(a.updated ?? ""));

  const active = items.filter((p) => p.status === "active" && !p.archived);
  const activeIds = new Set(active.map((p) => p.id));
  const nodes = new Map((graph?.nodes ?? []).map((n) => [n.id, n]));
  const related = new Map<string, { id: string; title: string; type: string | null; via: string }>();
  for (const e of graph?.edges ?? []) {
    const [proj, other] = activeIds.has(e.source) ? [e.source, e.target] : activeIds.has(e.target) ? [e.target, e.source] : [null, null];
    if (!proj || !other || activeIds.has(other)) continue;
    const n = nodes.get(other);
    if (n && !n.archived && n.type !== "project") related.set(other, { id: n.id, title: n.title, type: n.type, via: nodes.get(proj)?.title ?? "" });
  }
  const recent = [...items].filter((p) => !p.archived).sort((a, b) => b.mtime_ns - a.mtime_ns).slice(0, 5);

  return (
    <div className="mx-auto max-w-[1300px] px-8 py-8 animate-in">
      <PageHeader title="Progetti"
        subtitle={`${active.length} attivi · ${items.filter((p) => !p.archived).length} in totale. I progetti con stato “Da confermare” provengono da informazioni preliminari: verificane lo stato reale.`}
        actions={<Button variant="primary" onClick={() => openNew({ type: "project" })}><Plus className="size-3.5" /> Nuovo progetto</Button>} />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Segmented value={filter} onChange={setFilter} options={[
          { value: "open", label: "In corso" },
          ...meta.project_statuses.filter((s) => (data.counts[s] ?? 0) > 0 && s !== "archived").map((s) => ({ value: s, label: <>{label.status(s)} <span className="text-subtle tabular-nums">{data.counts[s]}</span></> })),
          { value: "archived", label: "Archiviati" },
          { value: "all", label: "Tutti" },
        ]} />
      </div>

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div>
          {visible.length === 0 ? (
            <Card><Empty icon={<FolderKanban className="size-6" />} action={<Button onClick={() => openNew({ type: "project" })}><Plus className="size-3.5" /> Nuovo progetto</Button>}>
              {items.length ? "Nessun progetto in questo stato." : "Nessun progetto ancora."}
            </Empty></Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">{visible.map((p) => <ProjectCard key={p.path} p={p} links={linkCount.get(p.id) ?? 0} />)}</div>
          )}
        </div>
        <aside className="space-y-4">
          <Card title="Scadenze (30 giorni)">
            {data.deadlines.length === 0 ? <Empty>Nessuna scadenza vicina.</Empty> : data.deadlines.map((p) => (
              <Link key={p.path} to={docUrl(p.id)} className="flex items-center gap-2 border-b border-line px-4 py-2 text-[13px] last:border-0 hover:bg-elevated/60">
                <span className="flex-1 truncate">{p.title}</span><Due d={p.target_date} status={p.status} />
              </Link>
            ))}
          </Card>
          <Card title="Aggiornati di recente">
            {recent.length === 0 ? <Empty /> : recent.map((p) => (
              <Link key={p.path} to={docUrl(p.id)} className="flex items-center gap-2 border-b border-line px-4 py-2 text-[13px] last:border-0 hover:bg-elevated/60">
                <span className="flex-1 truncate">{p.title}</span><StatusBadge value={p.status} />
              </Link>
            ))}
          </Card>
          <Card title="Conoscenza collegata ai progetti attivi">
            {related.size === 0 ? <Empty>Nessun documento collegato ai progetti attivi.</Empty> : [...related.values()].slice(0, 12).map((n) => (
              <Link key={n.id} to={docUrl(n.id)} className="flex items-center gap-2 border-b border-line px-4 py-2 text-[13px] last:border-0 hover:bg-elevated/60">
                <TypeIcon type={n.type} size="sm" /><span className="min-w-0 flex-1"><span className="block truncate">{n.title}</span><span className="block truncate text-[11px] text-subtle">↔ {n.via}</span></span>
              </Link>
            ))}
          </Card>
        </aside>
      </div>
    </div>
  );
}
