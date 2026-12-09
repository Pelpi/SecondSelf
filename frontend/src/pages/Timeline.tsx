import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { api, type DocSummary } from "../lib/api";
import { label } from "../lib/i18n";
import { useApi, useDataChanged } from "../lib/useApi";
import { cn, formatDate } from "../lib/utils";
import { PageHeader, Spinner, StatusBadge } from "../components/ui";

type Mode = "event" | "created" | "updated";
const dateOf = (d: DocSummary, m: Mode) => (m === "event" ? d.event_date : m === "created" ? d.created : d.updated);

export function Timeline() {
  const [mode, setMode] = useState<Mode>("event");
  const { data, reload } = useApi(() => api.list({ limit: 5000, sort: "event" }));
  useDataChanged(useCallback(() => { reload(); }, [reload]));
  const items = (data ?? []).filter((d) => dateOf(d, mode)).sort((a, b) => (dateOf(b, mode)! > dateOf(a, mode)! ? 1 : -1));
  const years = new Map<string, DocSummary[]>();
  for (const d of items) { const y = dateOf(d, mode)!.slice(0, 4); years.set(y, [...(years.get(y) ?? []), d]); }
  const modes: [Mode, string][] = [["event", "Data dell'evento"], ["created", "Data di registrazione"], ["updated", "Ultima modifica"]];
  return (
    <div className="mx-auto max-w-4xl px-8 py-8 animate-in">
      <PageHeader title="Cronologia" subtitle="Le date degli eventi sono distinte da quelle di registrazione e modifica." />
      <div className="mb-6 inline-flex rounded-md border border-line p-0.5">
        {modes.map(([m, l]) => (
          <button key={m} onClick={() => setMode(m)} className={cn("rounded px-3 h-7 text-[12px] cursor-pointer", mode === m ? "bg-elevated text-fg" : "text-muted")}>{l}</button>
        ))}
      </div>
      {!data ? <Spinner /> : items.length === 0 ? (
        <p className="text-[13px] text-subtle">Nessun documento ha una {mode === "event" ? "data dell'evento (campo event_date)" : "data"}.</p>
      ) : [...years.entries()].map(([y, docs]) => (
        <section key={y} className="mb-8">
          <h2 className="mb-3 text-[12px] font-semibold tracking-wider text-subtle">{y}</h2>
          <ol className="relative border-l border-line ml-1.5">
            {docs.map((d) => (
              <li key={d.path} className="ml-5 pb-4">
                <span className="absolute -left-[4.5px] mt-1.5 size-2 rounded-full border border-line-strong bg-surface" />
                <div className="text-[11px] text-subtle tabular-nums">{formatDate(dateOf(d, mode))}</div>
                <Link to={`/doc/${encodeURIComponent(d.id)}`} className="text-[13px] font-medium hover:text-accent">{d.title}</Link>
                <div className="mt-0.5 flex items-center gap-2 text-[11px] text-subtle">{label.type(d.type)} <StatusBadge value={d.status} /></div>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
