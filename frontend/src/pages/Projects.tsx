import { useCallback, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, FolderKanban, Plus } from "lucide-react";
import { api, docUrl } from "../lib/api";
import { label } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { useShell } from "../lib/shell";
import { TypeIcon } from "../lib/types";
import { useApi, useDataChanged } from "../lib/useApi";
import { daysUntil, formatDate } from "../lib/utils";
import { roomByKey } from "../lib/rooms";
import { Badge, Button, Empty, Loading, PageHeader, Segmented, StatusBadge } from "../components/ui";
import { Volume } from "../components/Volume";

const ORDER = ["active", "planning", "idea", "on_hold", "unknown", "completed", "abandoned", "archived"];

function Due({ d, status }: { d: string | null; status: string | null }) {
  const n = daysUntil(d);
  if (n === null) return null;
  if (status === "completed") return <span className="text-[11px] text-subtle">{formatDate(d)}</span>;
  return <Badge tone={n < 0 ? "danger" : n <= 7 ? "warn" : "neutral"}><CalendarClock className="size-3" />{n < 0 ? `scaduto da ${-n} g` : n === 0 ? "oggi" : n <= 30 ? `tra ${n} g` : formatDate(d)}</Badge>;
}

function SideList({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="font-display mb-2 border-b border-line pb-2 text-[22px]">{title}</h2>
      <div>{children}</div>
    </section>
  );
}

const sideRow = "flex items-center gap-2 border-b border-line py-2.5 text-[13.5px] transition-colors last:border-0 hover:text-accent";

export function Projects() {
  const meta = useMeta();
  const { openNew } = useShell();
  const { data, reload } = useApi(api.projects);
  const { data: graph, reload: reloadGraph } = useApi(() => api.graph(true));
  useDataChanged(useCallback(() => { reload(); reloadGraph(); }, [reload, reloadGraph]));
  const [filter, setFilter] = useState<string>("open");

  if (!data) return <Loading label="Apro il laboratorio" />;
  const room = roomByKey("workshop")!;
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
    <div className="mx-auto max-w-[1300px] px-8 py-8">
      <PageHeader kicker="Progetti" hue={room.hue} title={room.name}
        subtitle={`${active.length} ${active.length === 1 ? "progetto attivo" : "progetti attivi"} su ${items.filter((p) => !p.archived).length}. I progetti con stato “Da confermare” provengono da informazioni preliminari: verificane lo stato reale.`}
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
            <div className="rounded-[8px] border border-dashed border-line-strong py-6">
              <Empty icon={<FolderKanban className="size-6" />} action={<Button onClick={() => openNew({ type: "project" })}><Plus className="size-3.5" /> Nuovo progetto</Button>}>
                {items.length ? "Nessun progetto in questo stato." : "Il banco è libero. Un progetto è un documento con attività, milestone e una scadenza."}
              </Empty>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">{visible.map((p) => <Volume key={p.path} doc={p} />)}</div>
          )}
        </div>
        <aside className="space-y-9">
          <SideList title="Scadenze vicine">
            {data.deadlines.length === 0 ? <p className="py-2 text-[13px] text-subtle">Nessuna scadenza nei prossimi 30 giorni.</p> : data.deadlines.map((p) => (
              <Link key={p.path} to={docUrl(p.id)} className={sideRow}>
                <span className="flex-1 truncate">{p.title}</span><Due d={p.target_date} status={p.status} />
              </Link>
            ))}
          </SideList>
          <SideList title="Toccati di recente">
            {recent.length === 0 ? <p className="py-2 text-[13px] text-subtle">Ancora nessun progetto.</p> : recent.map((p) => (
              <Link key={p.path} to={docUrl(p.id)} className={sideRow}>
                <span className="flex-1 truncate">{p.title}</span><StatusBadge value={p.status} />
              </Link>
            ))}
          </SideList>
          <SideList title="Sul banco, accanto ai progetti attivi">
            {related.size === 0 ? <p className="py-2 text-[13px] text-subtle">Nessun documento collegato ai progetti attivi.</p> : [...related.values()].slice(0, 12).map((n) => (
              <Link key={n.id} to={docUrl(n.id)} className={sideRow}>
                <TypeIcon type={n.type} size="sm" /><span className="min-w-0 flex-1"><span className="block truncate">{n.title}</span><span className="block truncate text-[11.5px] text-subtle">per {n.via}</span></span>
              </Link>
            ))}
          </SideList>
        </aside>
      </div>
    </div>
  );
}
