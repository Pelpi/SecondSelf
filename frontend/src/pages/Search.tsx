import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type SearchHit } from "../lib/api";
import { label } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { formatDate } from "../lib/utils";
import { Card, ConfidenceBadge, Empty, Input, PageHeader, Select, Spinner, StatusBadge } from "../components/ui";
import { Snippet } from "../components/CommandPalette";

export function SearchPage() {
  const meta = useMeta();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const [type, setType] = useState("");
  const [section, setSection] = useState("");
  const [sort, setSort] = useState("relevance");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  useEffect(() => {
    if (!q.trim()) { setHits([]); return; }
    setHits(null);
    const h = setTimeout(() => api.search(q, { type: type || undefined, section: section || undefined }).then(setHits), 150);
    return () => clearTimeout(h);
  }, [q, type, section]);
  const sorted = hits && (sort === "date" ? [...hits].sort((a, b) => ((b.updated ?? "") > (a.updated ?? "") ? 1 : -1)) : hits);
  return (
    <div className="mx-auto max-w-4xl px-8 py-8 animate-in">
      <PageHeader title="Ricerca" subtitle="Ricerca full-text locale (SQLite FTS5) su titoli, tag e contenuti." />
      <div className="flex gap-2 mb-4">
        <Input autoFocus value={q} placeholder="Cerca…" onChange={(e) => setParams({ q: e.target.value })} />
        <Select value={type} onChange={(e) => setType(e.target.value)}><option value="">Tutti i tipi</option>{meta.types.map((x) => <option key={x} value={x}>{label.type(x)}</option>)}</Select>
        <Select value={section} onChange={(e) => setSection(e.target.value)}><option value="">Tutte le sezioni</option>{meta.sections.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value)}><option value="relevance">Rilevanza</option><option value="date">Data</option></Select>
      </div>
      <Card>
        {!sorted ? <div className="py-8 flex justify-center"><Spinner /></div> : sorted.length === 0 ? <Empty>{q ? "Nessun risultato." : "Scrivi qualcosa da cercare."}</Empty> : sorted.map((h) => (
          <Link key={h.path} to={`/doc/${encodeURIComponent(h.id)}`} className="block border-b border-line last:border-0 px-4 py-3 hover:bg-elevated/60">
            <div className="flex items-center gap-2">
              <span className="font-medium text-[13px]">{h.title}</span>
              <span className="text-[11px] text-subtle">{label.type(h.type)} · {h.section}</span>
              <StatusBadge value={h.status} /><ConfidenceBadge value={h.confidence} />
              <span className="ml-auto text-[11px] text-subtle">{formatDate(h.updated)}</span>
            </div>
            <p className="mt-1 text-[12px] text-muted"><Snippet text={h.snippet} /></p>
            <div className="mt-1 text-[11px] text-subtle">Fonte: {h.source ?? "—"} · {h.related_count} collegamenti{h.tags.length ? ` · #${h.tags.join(" #")}` : ""}</div>
          </Link>
        ))}
      </Card>
    </div>
  );
}
