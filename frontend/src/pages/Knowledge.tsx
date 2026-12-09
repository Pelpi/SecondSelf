import { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { api } from "../lib/api";
import { label } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { useShell } from "../lib/shell";
import { useApi, useDataChanged } from "../lib/useApi";
import { cn } from "../lib/utils";
import { Button, Card, DocRow, Empty, PageHeader, Select, Spinner } from "../components/ui";

export function KnowledgePage() {
  const meta = useMeta();
  const { openNew } = useShell();
  const [params, setParams] = useSearchParams();
  const section = params.get("section") ?? "";
  const tag = params.get("tag") ?? "";
  const [type, setType] = useState("");
  const [sort, setSort] = useState("updated");
  const all = useApi(() => api.list({ limit: 5000, include_system: true }));
  const docs = useApi(() => api.list({ section: section || undefined, tag: tag || undefined, type: type || undefined, sort, limit: 2000, include_system: section === "00_SYSTEM" }), [section, tag, type, sort]);
  const tags = useApi(api.tags);
  useDataChanged(useCallback(() => { all.reload(); docs.reload(); tags.reload(); }, [])); // eslint-disable-line react-hooks/exhaustive-deps

  const counts: Record<string, number> = {};
  for (const d of all.data ?? []) if (d.type !== "system") counts[d.section] = (counts[d.section] ?? 0) + 1;
  const current = meta.sections.find((s) => s.key === section);
  const set = (k: string, v: string) => { const p = new URLSearchParams(params); v ? p.set(k, v) : p.delete(k); setParams(p); };

  return (
    <div className="mx-auto max-w-6xl px-8 py-8 animate-in">
      <PageHeader title="Conoscenza" subtitle="Tutte le sezioni della vault. Ogni documento è un file Markdown leggibile anche senza l'app."
        actions={<Button onClick={() => openNew({ section: section || undefined, type: current?.default_type })}><Plus className="size-3.5" /> Nuovo</Button>} />
      <div className="grid gap-6 md:grid-cols-[220px_minmax(0,1fr)]">
        <nav className="space-y-px">
          <button onClick={() => set("section", "")} className={cn("flex w-full items-center justify-between rounded-md px-2.5 h-8 text-[13px] cursor-pointer", !section ? "bg-elevated font-medium" : "text-muted hover:bg-elevated/60")}>
            Tutte <span className="text-[11px] text-subtle tabular-nums">{Object.values(counts).reduce((a, b) => a + b, 0)}</span>
          </button>
          {meta.sections.filter((s) => s.key !== "99_ASSETS").map((s) => (
            <button key={s.key} onClick={() => set("section", s.key)} className={cn("flex w-full items-center justify-between rounded-md px-2.5 h-8 text-[13px] cursor-pointer", section === s.key ? "bg-elevated font-medium" : "text-muted hover:bg-elevated/60")}>
              <span className="truncate"><span className="font-mono text-[10px] text-subtle mr-1.5">{s.key.slice(0, 2)}</span>{s.label}</span>
              <span className="text-[11px] text-subtle tabular-nums">{counts[s.key] ?? 0}</span>
            </button>
          ))}
          {tags.data && tags.data.length > 0 && (
            <div className="pt-5">
              <div className="px-2.5 pb-2 text-[11px] uppercase tracking-wider text-subtle">Tag</div>
              <div className="flex flex-wrap gap-1 px-2">
                {tags.data.slice(0, 40).map((x) => (
                  <button key={x.tag} onClick={() => set("tag", tag === x.tag ? "" : x.tag)} className={cn("rounded border px-1.5 h-5 text-[11px] cursor-pointer", tag === x.tag ? "border-accent text-accent" : "border-line text-muted hover:text-fg")}>
                    #{x.tag}
                  </button>
                ))}
              </div>
            </div>
          )}
        </nav>
        <div>
          {current && <p className="mb-3 text-[13px] text-muted">{current.purpose}</p>}
          <div className="mb-3 flex items-center gap-2">
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Tutti i tipi</option>
              {meta.types.map((x) => <option key={x} value={x}>{label.type(x)}</option>)}
            </Select>
            <Select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="updated">Ultima modifica</option>
              <option value="created">Data di registrazione</option>
              <option value="event">Data evento</option>
              <option value="title">Titolo</option>
            </Select>
            {tag && <Button size="sm" variant="ghost" onClick={() => set("tag", "")}>#{tag} ✕</Button>}
          </div>
          <Card>
            {!docs.data ? <div className="py-10 flex justify-center"><Spinner /></div>
              : docs.data.length ? docs.data.map((d) => <DocRow key={d.path} doc={d} showSection={!section} />)
              : <Empty>Nessun documento in questa vista.</Empty>}
          </Card>
        </div>
      </div>
    </div>
  );
}
