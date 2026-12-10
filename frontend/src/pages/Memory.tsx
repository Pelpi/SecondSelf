import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, GitMerge, History, Quote, ScanSearch, X } from "lucide-react";
import { ai, type Candidate, type Memory, type MemoryCandidate } from "../lib/ai";
import { docUrl } from "../lib/api";
import { dataChanged, useApi } from "../lib/useApi";
import { cn, formatDate, formatStamp } from "../lib/utils";
import { useApproval } from "../components/Approval";
import { Badge, Button, Empty, ErrorBox, Field, Input, Loading, Modal, PageHeader, Segmented, Select, Spinner, Textarea } from "../components/ui";

const pct = (n: number) => `${Math.round(n * 100)}%`;

export function MemoryPage() {
  const { data, reload, error } = useApi(ai.memory);
  const run = useApproval();
  const [tab, setTab] = useState<"review" | "memories" | "sources">("review");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key); setErr(null);
    try { await fn(); await reload(); dataChanged(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  if (error) return <div className="mx-auto max-w-5xl px-8 py-8"><ErrorBox message={error} /></div>;
  if (!data) return <div className="py-16"><Loading /></div>;
  const current = data.memories.filter((m) => m.status === "current");

  return (
    <div className="mx-auto max-w-5xl px-8 py-8">
      <PageHeader kicker="Memoria" title="Il Registro delle Memorie"
        subtitle="Fatti, preferenze e decisioni proposti dall'AI a partire dai tuoi documenti. Niente diventa memoria confermata finché non lo approvi."
        actions={<Segmented value={tab} onChange={setTab} options={[
          { value: "review", label: `Da rivedere (${data.candidates.length})` },
          { value: "memories", label: `Memorie (${current.length})` },
          { value: "sources", label: `Da analizzare (${data.unprocessed.length})` },
        ]} />} />
      {err && <div className="mb-4"><ErrorBox message={err} /></div>}
      {note && <p className="mb-4 rounded-[5px] bg-info/10 px-3 py-2 text-[13px] text-info">{note}</p>}

      {tab === "review" && (data.candidates.length === 0
        ? <Empty icon={<Check className="size-6" />}>Nessuna proposta in attesa. Analizza un documento dalla scheda «Da analizzare» o dalla sua pagina.</Empty>
        : <div className="space-y-4">{data.candidates.map((c) => (
            <CandidateCard key={c.id} c={c} types={data.types} memories={current} busy={busy === c.id}
              onAccept={(b) => act(c.id, () => ai.acceptMemory(c.id, b))} onReject={() => act(c.id, () => ai.rejectMemory(c.id))}
              onMerge={(mid, content) => act(c.id, () => ai.mergeMemory(c.id, mid, content))} />
          ))}</div>)}

      {tab === "memories" && <MemoryList memories={data.memories} types={data.types} busy={busy}
        onHistorical={(id) => act(id, () => ai.historical(id))} onCurrent={(id) => act(id, () => ai.current(id))}
        onResolve={(id, other) => act(id, () => ai.resolve(id, other))} />}

      {tab === "sources" && (data.unprocessed.length === 0
        ? <Empty>Tutti i documenti sono già stati analizzati.</Empty>
        : <div className="divide-y divide-line rounded-[6px] border border-line">
            <p className="px-4 py-2.5 text-[12.5px] text-subtle">L'analisi usa il modello «avanzato». Prima di inviare qualcosa a un servizio esterno ti viene mostrato cosa esce. Le proposte senza un passaggio verificabile nel documento vengono scartate.</p>
            {data.unprocessed.map((d) => (
              <div key={d.id} className="flex items-center gap-3 px-4 py-2.5">
                <Link to={docUrl(d.id)} className="min-w-0 flex-1 truncate text-[14px] hover:underline">{d.title}</Link>
                <span className="text-[12px] text-subtle">{formatDate(d.updated?.slice(0, 10))}</span>
                <Button size="sm" disabled={!!busy} onClick={() => act(d.id, async () => {
                  const r = await run((approved) => ai.extract(d.id, approved));
                  if (r) setNote(`${r.created.length === 1 ? "Una proposta" : `${r.created.length} proposte`} da «${d.title}»${r.dropped_without_evidence ? `, ${r.dropped_without_evidence} scartate perché senza riscontro nel testo` : ""}.`);
                })}>{busy === d.id ? <Spinner /> : <ScanSearch className="size-3.5" />} Proponi memorie</Button>
              </div>
            ))}
          </div>)}
    </div>
  );
}

function CandidateCard({ c, types, memories, busy, onAccept, onReject, onMerge }: {
  c: Candidate<MemoryCandidate>; types: Record<string, string>; memories: Memory[]; busy: boolean;
  onAccept: (b: Record<string, string | undefined>) => void; onReject: () => void; onMerge: (mid: string, content?: string) => void;
}) {
  const d = c.data;
  const [content, setContent] = useState(d.content);
  const [type, setType] = useState(d.memory_type);
  const [validFrom, setValidFrom] = useState(d.valid_from ?? "");
  const [merge, setMerge] = useState(false);
  const related = d.related ?? [];
  const contrast = related.find((r) => r.relation === "updates" || r.relation === "contradicts");
  const accept = (resolution?: string) => onAccept({ content, memory_type: type, valid_from: validFrom || undefined, resolution, target: contrast?.memory_id });

  return (
    <article className={cn("rounded-[6px] border bg-surface", d.conflict ? "border-warn/50" : "border-line")}>
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <Badge tone="accent">{types[d.memory_type] ?? d.memory_type}</Badge>
          <Badge title="Quanto il modello è sicuro dell'estrazione">affidabilità {pct(d.confidence)}</Badge>
          {d.temporal && <Badge>{d.temporal === "current" ? "attuale" : d.temporal === "past" ? "passato" : d.temporal}</Badge>}
          {d.conflict && <Badge tone="warn">in contrasto con una memoria</Badge>}
          <span className="ml-auto text-subtle">{d.external ? "esterno" : "locale"} · {d.model} · {formatStamp(d.extracted_at)}</span>
        </div>
        <Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={2} className="font-read text-[16px]" aria-label="Contenuto della memoria" />
        <blockquote className="font-read flex gap-2 rounded-[4px] bg-deep/50 px-3 py-2 text-[13.5px] text-muted">
          <Quote className="mt-0.5 size-3.5 shrink-0 text-subtle" />
          <span>«{d.passage}» <Link to={docUrl(d.source_doc_id)} className="not-italic text-accent hover:underline">{d.source_title}</Link></span>
        </blockquote>
        {related.length > 0 && (
          <div className="space-y-1.5 text-[12.5px]">
            {related.map((r) => (
              <p key={r.memory_id} className={cn("rounded-[4px] px-3 py-1.5", r.relation === "contradicts" ? "bg-danger/8 text-danger" : r.relation === "updates" ? "bg-warn/8 text-warn" : "bg-elevated text-muted")}>
                {r.relation === "updates" ? "Sembra un cambiamento rispetto a" : r.relation === "contradicts" ? "Contraddice" : r.relation === "same" ? "Quasi uguale a" : "Simile a"}{" "}
                <Link to={docUrl(r.memory_id)} className="underline">{r.title ?? r.memory_id}</Link>{r.content ? `: «${r.content}»` : ""}{r.note ? ` (${r.note})` : ""}
              </p>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Tipo" className="w-48"><Select className="w-full" value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Valida dal" className="w-40"><Input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} /></Field>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2.5">
        {contrast ? (
          <>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => accept("supersede")} title="La memoria precedente diventa storica, con data di fine">Accetta: ho cambiato idea</Button>
            <Button size="sm" disabled={busy} onClick={() => accept("conflict")} title="Entrambe restano attuali e segnate come in contrasto">Accetta come contraddizione</Button>
          </>
        ) : <Button size="sm" variant="primary" disabled={busy} onClick={() => accept()}><Check className="size-3.5" /> Accetta</Button>}
        {memories.length > 0 && <Button size="sm" disabled={busy} onClick={() => setMerge(true)}><GitMerge className="size-3.5" /> Unisci a una memoria</Button>}
        <Button size="sm" variant="ghost" disabled={busy} onClick={onReject}><X className="size-3.5" /> Rifiuta</Button>
        {busy && <Spinner />}
      </div>
      <MergeDialog open={merge} onClose={() => setMerge(false)} memories={memories} preselect={related[0]?.memory_id} content={content} onMerge={(m, t) => { setMerge(false); onMerge(m, t); }} />
    </article>
  );
}

function MergeDialog({ open, onClose, memories, preselect, content, onMerge }: { open: boolean; onClose: () => void; memories: Memory[]; preselect?: string; content: string; onMerge: (id: string, content?: string) => void }) {
  const [target, setTarget] = useState(preselect ?? memories[0]?.id ?? "");
  const m = memories.find((x) => x.id === target);
  const [text, setText] = useState("");
  return (
    <Modal open={open} onClose={onClose} title="Unisci a una memoria esistente">
      <div className="space-y-3 p-4">
        <Field label="Memoria"><Select className="w-full" value={target} onChange={(e) => { setTarget(e.target.value); setText(""); }}>{memories.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</Select></Field>
        {m && <p className="text-[13px] text-muted">Attuale: «{m.content}»</p>}
        <Field label="Testo dopo l'unione (vuoto per lasciarlo invariato e aggiungere solo la fonte)"><Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={content} /></Field>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Annulla</Button><Button variant="primary" disabled={!target} onClick={() => onMerge(target, text || undefined)}>Unisci</Button></div>
      </div>
    </Modal>
  );
}

function MemoryList({ memories, types, busy, onHistorical, onCurrent, onResolve }: {
  memories: Memory[]; types: Record<string, string>; busy: string | null;
  onHistorical: (id: string) => void; onCurrent: (id: string) => void; onResolve: (id: string, other: string) => void;
}) {
  const [show, setShow] = useState<"current" | "all">("current");
  const [open, setOpen] = useState<string | null>(null);
  const list = memories.filter((m) => show === "all" || m.status === "current");
  if (!memories.length) return <Empty>Non ci sono ancora memorie confermate.</Empty>;
  return (
    <div>
      <div className="mb-3 flex justify-end"><Segmented value={show} onChange={setShow} options={[{ value: "current", label: "Attuali" }, { value: "all", label: "Con lo storico" }]} /></div>
      <div className="divide-y divide-line rounded-[6px] border border-line">
        {list.map((m) => (
          <div key={m.id} className={cn("px-4 py-3", m.status !== "current" && "opacity-70")}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="accent">{types[m.memory_type] ?? m.memory_type}</Badge>
              {m.status !== "current" && <Badge>storica</Badge>}
              {m.conflicts_with.length > 0 && <Badge tone="warn">in contrasto</Badge>}
              <span className="text-[12px] text-subtle">{m.valid_from ? `dal ${formatDate(m.valid_from)}` : ""}{m.valid_until ? ` al ${formatDate(m.valid_until)}` : ""}</span>
              <span className="ml-auto flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setOpen(open === m.id ? null : m.id)}><History className="size-3.5" /> Storia</Button>
                {m.status === "current"
                  ? <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => onHistorical(m.id)}>Non più valida</Button>
                  : <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => onCurrent(m.id)}>Torna attuale</Button>}
              </span>
            </div>
            <Link to={docUrl(m.id)} className="font-read mt-1.5 block text-[16px] hover:underline">{m.content}</Link>
            {m.conflicts_with.map((o) => (
              <p key={o} className="mt-1.5 text-[12.5px] text-warn">In contrasto con <Link className="underline" to={docUrl(o)}>{memories.find((x) => x.id === o)?.title ?? o}</Link>
                <button className="ml-2 cursor-pointer underline" onClick={() => onResolve(m.id, o)}>Segna come risolto</button></p>
            ))}
            {open === m.id && (
              <ol className="mt-2 space-y-1 border-l border-line pl-3 text-[12.5px] text-muted">
                {m.history.map((h, i) => <li key={i}><span className="tnum text-subtle">{formatStamp(h.at)}</span> {h.action}{h.note ? `: ${h.note}` : ""}{h.previous ? ` (prima: «${h.previous}»)` : ""}</li>)}
                {m.sources.map((s) => <li key={s.id}>Fonte: <Link to={docUrl(s.id)} className="underline">{s.id}</Link>{s.passage ? ` «${s.passage.slice(0, 160)}»` : ""}</li>)}
              </ol>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
