import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, MessagesSquare } from "lucide-react";
import { ai, type ConvPreview } from "../lib/ai";
import { docUrl } from "../lib/api";
import { dataChanged } from "../lib/useApi";
import { cn, formatStamp } from "../lib/utils";
import { Badge, Button, ErrorBox, Modal, Spinner } from "./ui";

/** Import exported AI conversations (ChatGPT, Claude, Gemini, Markdown, JSON). Parsed locally. */
export function ConversationImport() {
  const [prev, setPrev] = useState<ConvPreview | null>(null);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ created: { id: string; title: string }[]; skipped: { title: string }[] } | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = async (f?: File) => {
    if (!f) return;
    setBusy(true); setErr(null); setDone(null);
    try {
      const p = await ai.convPreview(f);
      setPrev(p);
      setSel(new Set(p.conversations.filter((c) => !c.duplicate_of).map((c) => c.index)));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const commit = async () => {
    if (!prev) return;
    setBusy(true); setErr(null);
    try { setDone(await ai.convCommit(prev.token, [...sel])); setPrev(null); dataChanged(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const toggle = (i: number) => setSel((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; });

  return (
    <div className="space-y-4">
      <div onClick={() => input.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); load(e.dataTransfer.files[0]); }}
        className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-line px-6 py-10 text-center hover:border-line-strong">
        {busy ? <Spinner className="size-6" /> : <MessagesSquare className="size-6 text-subtle" />}
        <p className="mt-3 text-[13px] font-medium">Trascina l'esportazione delle tue conversazioni</p>
        <p className="mt-1 max-w-xl text-[12px] text-subtle">ChatGPT (<code>conversations.json</code>), Claude (<code>conversations.json</code>), Gemini (Google Takeout, <code>MyActivity.json</code>), oppure Markdown o JSON generico. L'analisi avviene su questo computer; i testi sono conservati così come sono, e le date mancanti restano mancanti.</p>
        <input ref={input} type="file" accept=".json,.md,.markdown,.txt" className="hidden" onChange={(e) => { load(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {err && <ErrorBox message={err} />}
      {done && (
        <div className="rounded-[6px] border border-ok/40 bg-ok/5 px-4 py-3 text-[13px]">
          <p className="flex items-center gap-2 text-ok"><CheckCircle2 className="size-4" /> {done.created.length} conversazioni importate in 14_AI_CONTEXT/conversazioni{done.skipped.length ? `, ${done.skipped.length} saltate perché già presenti` : ""}.</p>
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">{done.created.slice(0, 12).map((c) => <Link key={c.id} to={docUrl(c.id)} className="text-accent hover:underline">{c.title}</Link>)}</div>
        </div>
      )}
      {prev && (
        <div className="rounded-[6px] border border-line bg-surface">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5 text-[13px]">
            <span className="font-medium">{prev.filename}</span><Badge>{prev.platform_label}</Badge>
            <span className="text-subtle">{prev.total} conversazioni, {sel.size} selezionate</span>
            <span className="ml-auto flex gap-1.5">
              <Button size="sm" variant="ghost" onClick={() => setSel(new Set(prev.conversations.map((c) => c.index)))}>Tutte</Button>
              <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Nessuna</Button>
              <Button size="sm" variant="primary" disabled={!sel.size || busy} onClick={commit}>{busy && <Spinner />} Importa {sel.size}</Button>
            </span>
          </div>
          <div className="max-h-[560px] divide-y divide-line overflow-y-auto">
            {prev.conversations.map((c) => (
              <div key={c.index} className={cn("flex items-start gap-3 px-4 py-2.5", !sel.has(c.index) && "opacity-60")}>
                <input type="checkbox" className="mt-1" checked={sel.has(c.index)} onChange={() => toggle(c.index)} aria-label={`Includi ${c.title}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button className="cursor-pointer text-left text-[14px] hover:underline" onClick={async () => setDetail(await ai.convDetail(prev.token, c.index))}>{c.title}</button>
                    <span className="text-[11.5px] text-subtle">{c.messages} messaggi · {c.created ? formatStamp(c.created) : "data sconosciuta"}</span>
                    {c.duplicate_of && <Badge tone="warn">già importata: {c.duplicate_of.title}</Badge>}
                  </div>
                  <p className="line-clamp-1 text-[12.5px] text-muted">{c.first_message}</p>
                  {c.warnings.map((w) => <p key={w} className="flex items-center gap-1 text-[11.5px] text-warn"><AlertTriangle className="size-3" /> {w}</p>)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail?.title ?? ""} width={720}>
        <div className="max-h-[70vh] space-y-3 overflow-y-auto p-4">
          {(detail?.messages ?? []).map((m: any, i: number) => (
            <div key={i} className={cn("rounded-[6px] px-3 py-2 text-[13px]", m.role === "user" ? "bg-elevated" : "border border-line")}>
              <div className="mb-1 text-[11px] text-subtle">{m.role === "user" ? "Tu" : m.role === "assistant" ? "Assistente" : m.role}{m.at ? ` · ${formatStamp(m.at)}` : ""}</div>
              <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
