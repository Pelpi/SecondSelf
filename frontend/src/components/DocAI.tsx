import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { BookMarked, FileText, Link2, MessageCircleQuestion, ScanSearch, Tags } from "lucide-react";
import { ai, type OpResult } from "../lib/ai";
import { docUrl, type Doc } from "../lib/api";
import { dataChanged } from "../lib/useApi";
import { useApproval } from "./Approval";
import { Button, ErrorBox, Modal, Spinner } from "./ui";

/** AI actions for one document. Every result is a proposal or a reading aid: nothing is written without a click. */
export function DocAI({ doc }: { doc: Doc }) {
  const run = useApproval();
  const nav = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; to?: string } | null>(null);
  const [result, setResult] = useState<{ title: string; kind: string; r: OpResult } | null>(null);
  const isMemory = !!(doc.frontmatter as Record<string, unknown> | undefined)?.memory;

  const go = async (key: string, fn: () => Promise<void>) => {
    setBusy(key); setErr(null); setNote(null);
    try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  const op = (key: string, title: string, kind: string, fn: (approved: boolean) => Promise<OpResult>) =>
    go(key, async () => { const r = await run(fn); if (r) setResult({ title, kind, r }); });
  const action = (key: string, Icon: typeof FileText, text: string, onClick: () => void, hint?: string) => (
    <button key={key} disabled={!!busy} onClick={onClick} title={hint}
      className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] px-2 py-1.5 text-left text-[12.5px] text-muted transition-colors hover:bg-elevated/60 hover:text-fg disabled:cursor-default disabled:opacity-50">
      {busy === key ? <Spinner className="size-3.5" /> : <Icon className="size-3.5" />}{text}
    </button>
  );

  return (
    <section className="border-b border-line pb-5 last:border-0">
      <h3 className="mb-2 font-display text-[19px] leading-none text-fg">Il Bibliotecario</h3>
      <div className="-mx-2 space-y-px">
        {action("ask", MessageCircleQuestion, "Fai una domanda su questo documento", () => nav(`/assistant?q=${encodeURIComponent(`Cosa dice «${doc.title}»?`)}`))}
        {action("sum", FileText, "Riassumi", () => op("sum", `Sintesi di «${doc.title}»`, "summary", (a) => ai.summarize("document", doc.id, false, a)))}
        {doc.type === "project" && action("brief", BookMarked, "Brief del progetto", () => op("brief", `Brief: ${doc.title}`, "brief", (a) => ai.brief(doc.id, a)), "Stato, decisioni, attività aperte e prossimi passi, dalle fonti collegate")}
        {!isMemory && action("mem", ScanSearch, "Proponi memorie", () => go("mem", async () => {
          const r = await run((a) => ai.extract(doc.id, a));
          if (r) setNote({ text: `${r.created.length === 1 ? "Una proposta" : `${r.created.length} proposte`} da rivedere${r.dropped_without_evidence ? `, ${r.dropped_without_evidence} scartate perché senza riscontro nel testo` : ""}.`, to: "/memory" });
        }))}
        {action("rel", Link2, "Cerca collegamenti", () => go("rel", async () => {
          const r = await ai.suggestRelations(doc.id);
          setNote({ text: r.created.length ? `${r.created.length} collegamenti proposti.` : "Nessun nuovo collegamento trovato.", to: r.created.length ? "/maintenance?tab=relations" : undefined });
        }), "Confronto locale con il resto della biblioteca")}
        {action("org", Tags, "Proponi catalogazione", () => go("org", async () => {
          const r = await run((a) => ai.organize(doc.id, a));
          if (r) setNote(r.candidate ? { text: "Catalogazione proposta.", to: "/maintenance?tab=organize" } : { text: r.message ?? "Nessuna modifica proposta." });
        }))}
      </div>
      {err && <div className="mt-2"><ErrorBox message={err} /></div>}
      {note && <p className="mt-2 text-[12px] text-info">{note.text} {note.to && <Link to={note.to} className="underline">Rivedi</Link>}</p>}
      {result && <ResultDialog result={result} onClose={() => setResult(null)} />}
    </section>
  );
}

export function ResultDialog({ result, onClose }: { result: { title: string; kind: string; r: OpResult }; onClose: () => void }) {
  const { r } = result;
  const [saved, setSaved] = useState<{ id: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal open onClose={onClose} title={result.title} width={760}>
      <div className="max-h-[72vh] space-y-4 overflow-y-auto p-5">
        {!r.grounded && <p className="rounded-[5px] bg-warn/10 px-3 py-2 text-[12.5px] text-warn">Nessuna fonte utilizzabile: il risultato non si basa sui tuoi documenti.</p>}
        <div className="prose prose-answer font-read text-[16px] leading-relaxed"><ReactMarkdown remarkPlugins={[remarkGfm]}>{r.text}</ReactMarkdown></div>
        {r.sources.length > 0 && (
          <div className="border-t border-line pt-3 text-[12px] text-subtle">
            <p className="mb-1">Fonti{r.provider ? ` · ${r.provider} · ${r.model}` : ""}{r.external ? " · servizio esterno" : ""}</p>
            <ol className="space-y-0.5">{r.sources.map((s) => <li key={s.chunk_id}>[{s.n}] <Link to={docUrl(s.doc_id)} className="hover:underline" onClick={onClose}>{s.title}</Link>{s.heading ? `, ${s.heading}` : ""}</li>)}</ol>
          </div>
        )}
        {err && <ErrorBox message={err} />}
        <div className="flex items-center justify-end gap-2">
          {saved ? <Link to={docUrl(saved.id)} onClick={onClose} className="text-[13px] text-ok hover:underline">Salvato: {saved.title}</Link>
            : <Button disabled={busy || !r.text} onClick={async () => {
                setBusy(true); setErr(null);
                try { const d = await ai.saveResult(result.title, r.text, r.sources, result.kind); setSaved(d); dataChanged(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
              }}>Salva come documento (certezza: dedotta)</Button>}
          <Button variant="ghost" onClick={onClose}>Chiudi</Button>
        </div>
      </div>
    </Modal>
  );
}
