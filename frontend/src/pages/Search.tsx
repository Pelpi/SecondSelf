import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ai, type Source } from "../lib/ai";
import { useApproval } from "../components/Approval";
import { Link2, Search as SearchIcon, X } from "lucide-react";
import { api, docUrl, type SearchHit } from "../lib/api";
import { label } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { TypeIcon } from "../lib/types";
import { useApi } from "../lib/useApi";
import { cn, formatDate } from "../lib/utils";
import { rememberSearch, Snippet } from "../components/CommandPalette";
import { AnimatePresence, motion } from "motion/react";
import { markOpening } from "../lib/transition";
import { Badge, Button, ConfidenceBadge, Empty, ErrorBox, Field, Input, PageHeader, Segmented, Select, StatusBadge } from "../components/ui";

type SMode = "keyword" | "semantic" | "ask";

export function SearchPage() {
  const meta = useMeta();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const types = (params.get("type") ?? "").split(",").filter(Boolean);
  const category = params.get("category") ?? "";
  const tag = params.get("tag") ?? "";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const archived = params.get("archived") ?? "include";
  const mode = (params.get("m") ?? "keyword") as SMode;
  const nav = useNavigate();
  const run = useApproval();
  const [sem, setSem] = useState<{ results: Source[]; embedder: { label: string; local: boolean; semantic: boolean } } | null>(null);
  const [semErr, setSemErr] = useState<string | null>(null);
  const [input, setInput] = useState(q);
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [loading, setLoading] = useState(false);
  const { data: categories } = useApi(api.categories);
  const { data: tags } = useApi(api.tags);

  const set = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace: true });
  };
  useEffect(() => { setInput(q); }, [q]);
  useEffect(() => {
    const h = setTimeout(() => { if (input !== q) set({ q: input || null }); }, 200);
    return () => clearTimeout(h);
  }, [input]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (mode !== "semantic" || !q.trim()) { setSem(null); return; }
    let live = true;
    setLoading(true); setSemErr(null);
    const filters = { types: types.length ? types : undefined, category: category || undefined, tags: tag ? [tag] : undefined,
      date_from: from || undefined, date_to: to || undefined, include_archived: archived !== "exclude" };
    run((approved) => ai.search(q, "hybrid", filters, approved))
      .then((r) => { if (live) setSem(r); })
      .catch((e) => live && setSemErr((e as Error).message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [mode, q, types.join(","), category, tag, from, to, archived]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (mode !== "keyword") return;
    if (!q.trim()) { setHits(null); return; }
    let live = true;
    setLoading(true);
    api.search(q, { type: types.join(",") || undefined, category: category || undefined, tag: tag || undefined,
      date_from: from || undefined, date_to: to || undefined, archived, limit: 100 })
      .then((r) => { if (live) { setHits(r); rememberSearch(q); } })
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [mode, q, types.join(","), category, tag, from, to, archived]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleType = (t: string) => set({ type: (types.includes(t) ? types.filter((x) => x !== t) : [...types, t]).join(",") || null });
  const filters = types.length + (category ? 1 : 0) + (tag ? 1 : 0) + (from || to ? 1 : 0);

  return (
    <div className="mx-auto max-w-[1200px] px-8 py-8">
      <PageHeader kicker="Ricerca" title="Il Catalogo" subtitle="Titoli, contenuto, tag, categorie, tipi, metadati e documenti collegati. Accenti e maiuscole sono ignorati; le parole parziali trovano le parole intere." />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Segmented value={mode} onChange={(v) => set({ m: v === "keyword" ? null : v })} options={[
          { value: "keyword", label: "Parole chiave" }, { value: "semantic", label: "Per significato" }, { value: "ask", label: "Chiedi alla biblioteca" },
        ]} />
        <span className="text-[12px] text-subtle">{mode === "keyword" ? "Indice testuale: veloce, esatto, sempre locale." : mode === "semantic" ? "Combina parole e vicinanza di significato, e spiega perché ogni passaggio è stato scelto." : "Il Bibliotecario risponde citando i documenti."}</span>
      </div>
      <form className="relative mb-5" onSubmit={(e) => { e.preventDefault(); if (mode === "ask" && input.trim()) nav(`/assistant?q=${encodeURIComponent(input.trim())}`); }}>
        <SearchIcon className="absolute left-4 top-1/2 size-5 -translate-y-1/2 text-subtle" />
        <Input autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder="Una parola, un titolo, un tag" className="font-read h-14 pl-12 text-[20px]" aria-label="Cerca" />
        {loading && <span className="loading-line absolute inset-x-0 -bottom-px h-px" aria-hidden />}
        {mode === "ask" && <Button type="submit" variant="primary" className="absolute right-3 top-1/2 -translate-y-1/2" disabled={!input.trim()}>Chiedi</Button>}
      </form>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_240px]">
        <div className="min-w-0">
          <div className="mb-3 flex items-center gap-2 text-[13px] text-muted">
            <span aria-live="polite">{loading ? "Cerco tra gli scaffali" : mode === "semantic" ? (sem ? `${sem.results.length} passaggi` : "") : hits ? `${hits.length} ${hits.length === 1 ? "risultato" : "risultati"}` : ""}</span>
            {mode === "semantic" && sem && <span className="text-[12px] text-subtle">· {sem.embedder.label}</span>}
            {filters > 0 && <button onClick={() => set({ type: null, category: null, tag: null, from: null, to: null })} className="ml-2 flex items-center gap-1 text-[12px] text-subtle hover:text-fg cursor-pointer"><X className="size-3" /> Rimuovi filtri ({filters})</button>}
          </div>
          {mode === "semantic" ? <SemanticResults q={q} sem={sem} err={semErr} /> : mode === "ask" ? (
            <Empty>Scrivi una domanda e premi Invio: si apre lo Scrittoio del Bibliotecario con la risposta e le fonti.</Empty>
          ) : <div className="overflow-hidden rounded-[8px] border border-line bg-surface">
            {!q.trim() ? <Empty icon={<SearchIcon className="size-6" />}>Scrivi qualcosa da cercare. <b>Ctrl K</b> apre la ricerca rapida da ogni pagina.</Empty>
              : hits && hits.length === 0 ? <Empty>Nessun risultato per “{q}”{filters ? " con questi filtri" : ""}. Prova una parola più corta o togli un filtro.</Empty>
              : <AnimatePresence initial={false} mode="popLayout">{(hits ?? []).map((h, i) => (
                <motion.div key={h.path} layout="position" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 12) * 0.025, duration: 0.22 } }} exit={{ opacity: 0, transition: { duration: 0.1 } }}>
                <Link to={docUrl(h.id)} state={{ peek: h }} viewTransition onClick={markOpening}
                  className={cn("flex items-start gap-3 border-b border-line px-4 py-3.5 transition-colors hover:bg-elevated/60", !!h.archived && "opacity-70")}>
                  <TypeIcon type={h.type} size="sm" className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span data-vt-title className="font-read text-[17px] leading-snug">{h.title}</span>
                      <span className="text-[11.5px] text-subtle">{label.type(h.type)}{h.category ? `, ${h.category}` : ""}</span>
                      <StatusBadge value={h.status} /><ConfidenceBadge value={h.confidence !== "confirmed" ? h.confidence : null} />
                      {h.match === "related" && <Badge tone="info"><Link2 className="size-3" />collegato</Badge>}
                      {!!h.archived && <Badge>archiviato</Badge>}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[13px] text-muted"><Snippet text={h.snippet} /></p>
                    {h.tags.length > 0 && <div className="mt-1 text-[11.5px] text-subtle">{h.tags.map((x) => `#${x}`).join(" ")}</div>}
                  </div>
                  <span className="tnum shrink-0 font-mono text-[11px] text-subtle">{formatDate(h.updated)}</span>
                </Link>
                </motion.div>
              ))}</AnimatePresence>}
          </div>}
        </div>
        <aside className="space-y-4 text-[12px]">
          <div>
            <div className="mb-1.5 text-[12px] text-muted">Tipo</div>
            <div className="flex flex-wrap gap-1">
              {meta.types.map((t) => (
                <button key={t} onClick={() => toggleType(t)} aria-pressed={types.includes(t)} className={cn("flex h-6 items-center gap-1 rounded-full border px-2 transition-colors cursor-pointer", types.includes(t) ? "border-accent bg-accent-soft text-fg" : "border-line text-muted hover:text-fg")}>
                  <TypeIcon type={t} size="sm" className="!size-4" />{label.type(t)}
                </button>
              ))}
            </div>
          </div>
          <Field label="Categoria">
            <Select className="w-full" value={category} onChange={(e) => set({ category: e.target.value || null })}>
              <option value="">Tutte</option>{(categories ?? []).map((c) => <option key={c.category} value={c.category}>{c.category}</option>)}
            </Select>
          </Field>
          <Field label="Tag">
            <Select className="w-full" value={tag} onChange={(e) => set({ tag: e.target.value || null })}>
              <option value="">Tutti</option>{(tags ?? []).map((x) => <option key={x.tag} value={x.tag}>#{x.tag} ({x.n})</option>)}
            </Select>
          </Field>
          <Field label="Modificato dal"><Input type="date" value={from} onChange={(e) => set({ from: e.target.value || null })} /></Field>
          <Field label="Modificato fino al"><Input type="date" value={to} onChange={(e) => set({ to: e.target.value || null })} /></Field>
          <Field label="Archiviati">
            <Select className="w-full" value={archived} onChange={(e) => set({ archived: e.target.value === "include" ? null : e.target.value })}>
              <option value="include">Inclusi</option><option value="exclude">Esclusi</option><option value="only">Solo archiviati</option>
            </Select>
          </Field>
        </aside>
      </div>
    </div>
  );
}

function SemanticResults({ q, sem, err }: { q: string; sem: { results: Source[] } | null; err: string | null }) {
  if (err) return <ErrorBox message={err} />;
  if (!q.trim()) return <Empty icon={<SearchIcon className="size-6" />}>Descrivi cosa cerchi con parole tue.</Empty>;
  if (!sem) return null;
  if (!sem.results.length) return <Empty>Nella biblioteca non c'è niente di abbastanza vicino a “{q}”.</Empty>;
  return (
    <div className="space-y-2">
      {sem.results.map((s) => (
        <Link key={s.chunk_id} to={docUrl(s.doc_id)} className="block rounded-[6px] border border-line bg-surface px-4 py-3 transition-colors hover:bg-elevated/60">
          <div className="flex flex-wrap items-center gap-2">
            <TypeIcon type={s.type} size="sm" />
            <span className="font-read text-[17px]">{s.title}</span>
            {s.heading && <span className="text-[12px] text-subtle">{s.heading}</span>}
            {s.similarity !== null && <span className="ml-auto font-mono text-[11px] text-subtle">{s.similarity.toFixed(2)}</span>}
          </div>
          <p className="font-read mt-1 line-clamp-3 text-[13.5px] text-muted">{s.text}</p>
          <p className="mt-1 text-[11.5px] text-subtle">Perché: {s.reasons.join("; ")}</p>
        </Link>
      ))}
    </div>
  );
}
