import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowUp, BookOpen, Check, Copy, CornerDownLeft, Globe, HardDrive, MapPin, MessageSquarePlus, Pencil, RefreshCw, Settings2, Square, Trash2,
} from "lucide-react";
import { ai, ask, ApprovalNeeded, MODE_LABEL, visibleAnswer, type AIStatus, type Chat, type ChatMessage, type Source } from "../lib/ai";
import { AGENT_LOOK, type AgentId } from "../lib/residents";
import { docUrl } from "../lib/api";
import { label } from "../lib/i18n";
import { useApi } from "../lib/useApi";
import { cn, formatDate } from "../lib/utils";
import { useApproval } from "../components/Approval";
import { Badge, Button, ErrorBox, Select, Spinner, Textarea } from "../components/ui";
import { CallimacoPortrait, STATE_LABEL, TRUST, trustOf, type CallimacoState } from "../components/Callimaco";
import { allBuildings, towerByKey } from "../lib/towers";
import { placeUrl, useCastle } from "../lib/castle";

const EXAMPLES = [
  "A quali progetti sto lavorando?",
  "Quali idee ho già esplorato?",
  "Cosa ho deciso sul progetto più recente?",
  "Quali interessi ricorrono di più nel mio archivio?",
  "Ho già discusso qualcosa di simile in passato?",
  "Quali competenze ho sviluppato?",
];
const SCOPES: Record<string, { label: string; filters: Record<string, unknown> }> = {
  all: { label: "Tutto il castello", filters: {} },
  conversations: { label: "Conversazioni importate", filters: { sections: ["14_AI_CONTEXT"] } },
  projects: { label: "Progetti e decisioni", filters: { types: ["project", "decision"] } },
  identity: { label: "Identità e preferenze", filters: { sections: ["01_IDENTITY", "09_PREFERENCES", "08_GOALS"] } },
  ideas: { label: "Idee e ipotesi", filters: { types: ["idea", "hypothesis"] } },
};

/** Turn [n] citations into links the renderer can intercept. */
const linkCitations = (t: string) => t.replace(/\[(\d+)\]/g, (_m, n) => `[\\[${n}\\]](#cite-${n})`);

export function LibrarianPage() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const run = useApproval();
  const chatId = params.get("c");
  const { data: status, reload: reloadStatus } = useApi(ai.status);
  const { data: chats, reload: reloadChats } = useApi(ai.chats);
  const [chat, setChat] = useState<Chat | null>(null);
  const [input, setInput] = useState(params.get("q") ?? "");
  const castle = useCastle();
  const scopes = useMemo<typeof SCOPES>(() => ({
    all: SCOPES.all,
    ...Object.fromEntries(allBuildings().filter((t) => !castle || castle.structures.some((s) => s.slug === t.key && s.archive_status === "active"))
      .map((t) => [t.key, { label: t.name, filters: { towers: [t.key] } }])),
    ...SCOPES,
  }), [castle]);
  const [scope, setScope] = useState(() => params.get("tower") || "all");
  const [override, setOverride] = useState<string>("");
  // talking to an inhabitant: Callimaco (default), "auto" (Callimaco may hand over), or a specialist
  const [agent, setAgent] = useState<string>(() => params.get("agent") ?? "");
  const [streaming, setStreaming] = useState<ChatMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [focusMsg, setFocusMsg] = useState<number | null>(null);
  const [activeCite, setActiveCite] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setErr(null);
    if (!chatId) { setChat(null); return; }
    ai.chat(chatId).then(setChat).catch(() => setParams({}, { replace: true }));
  }, [chatId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [chat?.messages.length, streaming?.content]);

  const models = useMemo(() => (status?.providers ?? []).flatMap((p) =>
    p.models.filter((m) => m.capabilities.includes("chat")).map((m) => ({ key: `${p.id}::${m.name}`, label: `${p.label} · ${m.label}`, local: p.local }))), [status]);
  const ov = override ? { provider: override.split("::")[0], model: override.split("::")[1] } : undefined;
  const active = override ? models.find((m) => m.key === override) : status?.chat
    ? { label: `${status.chat.provider} · ${status.chat.model}`, local: status.chat.local } : null;

  const messages = chat?.messages ?? [];
  const shownSourcesIdx = focusMsg ?? [...messages.keys()].reverse().find((i) => messages[i].role === "assistant") ?? null;
  const panelMsg = streaming ?? (shownSourcesIdx !== null ? messages[shownSourcesIdx] : null);

  const send = useCallback(async (opts: { question?: string; regenerate?: boolean; edit_index?: number }) => {
    const question = (opts.question ?? "").trim();
    if (!opts.regenerate && !question) return;
    setErr(null); setBusy(true); setFocusMsg(null); setActiveCite(null); setEditing(null);
    const body = { chat_id: chat?.id ?? null, question, regenerate: !!opts.regenerate, edit_index: opts.edit_index,
      filters: (scopes[scope] ?? scopes.all).filters, override: ov, agent: agent || undefined };
    const optimistic: Chat | null = chat ? { ...chat, messages: [...chat.messages] } : null;
    if (optimistic) {
      if (opts.regenerate) { while (optimistic.messages.length && optimistic.messages.at(-1)!.role === "assistant") optimistic.messages.pop(); }
      if (opts.edit_index !== undefined) optimistic.messages.splice(opts.edit_index);
      if (!opts.regenerate) optimistic.messages.push({ role: "user", content: question, at: new Date().toISOString() });
      setChat(optimistic);
    } else {
      setChat({ id: "", title: question.slice(0, 70), created: "", updated: "", messages: [{ role: "user", content: question, at: "" }] });
    }
    setInput("");
    abort.current = new AbortController();
    try {
      const out = await run((approved) => ask({ ...body, approved }, (ev) => {
        if (ev.type === "meta") {
          setStreaming({ role: "assistant", content: "", at: "", provider: ev.provider, model: ev.model, external: ev.external,
            grounded: ev.grounded, sources: ev.sources, withheld: ev.withheld, places: ev.places,
            agent: ev.agent, delegated_by: ev.delegated_by });
          if (!chat || chat.id !== ev.chat_id) setParams({ c: ev.chat_id }, { replace: true });
        } else if (ev.type === "delta") {
          setStreaming((s) => s && { ...s, content: s.content + ev.text });
        } else if (ev.type === "done") {
          setStreaming(null);
          setChat((c) => c && { ...c, messages: [...c.messages, ev.message] });
        } else if (ev.type === "error") {
          setStreaming(null);
          setErr(`${ev.message} ${ev.hint}`);
        }
      }, abort.current!.signal).then(() => true));
      if (out === null) { setChat(chat); setInput(question); }
      reloadChats();
      const id = new URLSearchParams(window.location.search).get("c");
      if (id) ai.chat(id).then(setChat).catch(() => {});
    } catch (e) {
      if ((e as Error).name !== "AbortError") setErr(e instanceof ApprovalNeeded ? "Operazione non approvata." : (e as Error).message);
      setStreaming(null);
      setChat(chat);
      if (!opts.regenerate) setInput(question);
    } finally {
      setBusy(false);
    }
  }, [chat, scope, ov, agent, run, setParams, reloadChats]);

  // ?q= from the search page or the castle ("Chiedi a Callimaco")
  const asked = useRef(false);
  useEffect(() => {
    const q = params.get("q");
    if (q && !asked.current && status?.chat) { asked.current = true; setParams({}, { replace: true }); send({ question: q }); }
    else if (!q && params.get("tower") && !chatId) setParams({}, { replace: true });
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  const newChat = () => { setParams({}); setChat(null); setStreaming(null); setErr(null); setInput(""); };
  const noModel = status && !status.chat && !override;
  const lastAnswer = [...messages].reverse().find((m) => m.role === "assistant");
  const calState: CallimacoState = err ? "error"
    : streaming ? (streaming.content ? "answering" : "thinking")
    : busy ? "searching"
    : input.trim() ? "listening"
    : lastAnswer?.grounded === false ? "uncertain"
    : new Set((lastAnswer?.cited ?? []).map((n) => lastAnswer?.sources?.find((x) => x.n === n)?.doc_id)).size >= 2 ? "linking"
    : "idle";

  return (
    <div className="grid h-[calc(100vh-3rem)] grid-cols-1 lg:grid-cols-[230px_minmax(0,1fr)_340px]">
      {/* conversations */}
      <aside className="hidden flex-col border-r border-line bg-deep/40 lg:flex">
        <div className="p-3"><Button className="w-full justify-center" onClick={newChat}><MessageSquarePlus className="size-3.5" /> Nuova consultazione</Button></div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {(chats ?? []).length === 0 && <p className="px-2 text-[12.5px] text-subtle">Le consultazioni restano su questo dispositivo.</p>}
          {(chats ?? []).map((c) => (
            <div key={c.id} className={cn("group flex items-center rounded-[5px] pr-1", c.id === chatId ? "bg-elevated" : "hover:bg-elevated/60")}>
              <button onClick={() => setParams({ c: c.id })} className="min-w-0 flex-1 cursor-pointer px-2.5 py-2 text-left">
                <span className="block truncate text-[13px]">{c.title}</span>
                <span className="text-[11px] text-subtle">{formatDate(c.updated.slice(0, 10))}</span>
              </button>
              <button title="Elimina la consultazione" aria-label="Elimina la consultazione" onClick={async () => { await ai.deleteChat(c.id); if (c.id === chatId) newChat(); reloadChats(); }}
                className="cursor-pointer rounded p-1 text-subtle opacity-0 hover:text-danger group-hover:opacity-100 focus:opacity-100"><Trash2 className="size-3.5" /></button>
            </div>
          ))}
        </div>
      </aside>

      {/* conversation */}
      <section className="flex min-h-0 flex-col">
        <header className="flex flex-wrap items-center gap-3 border-b border-line px-6 py-3">
          <CallimacoPortrait state={calState} size={44} />
          <div className="min-w-0 flex-1">
            <h1 className="font-display truncate text-[24px] leading-tight">{chat?.title || "Callimaco"}</h1>
            <p className="text-[12px] text-subtle" aria-live="polite">
              <span className="font-medium text-muted">{STATE_LABEL[calState]}</span>
              {!messages.length && " · Risponde solo dai tuoi documenti e mostra ogni fonte. Nulla entra nell'archivio senza il tuo consenso."}
            </p>
          </div>
          <ModeBadge status={status} />
          {models.length > 0 && (
            <Select aria-label="Modello" value={override} onChange={(e) => setOverride(e.target.value)} className="h-8 max-w-[260px] text-[12.5px]">
              <option value="">{status?.chat ? `Predefinito: ${status.chat.model}` : "Scegli un modello"}</option>
              {models.map((m) => <option key={m.key} value={m.key}>{m.label}{m.local ? " (locale)" : ""}</option>)}
            </Select>
          )}
          <Link to="/ai" className="text-subtle hover:text-fg" title="Impostazioni AI" aria-label="Impostazioni AI"><Settings2 className="size-4" /></Link>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[46rem] px-6 py-8">
            {noModel && (
              <div className="parchment mb-8 rounded-[4px] border border-line p-6">
                <h2 className="font-display text-[26px]">Callimaco non ha ancora un modello</h2>
                <p className="mt-2 text-[14px] leading-relaxed text-muted">Aggiungi un provider (Claude, OpenAI, Gemini, un'API compatibile o Ollama per lavorare in locale) e scegli il modello per la conversazione.
                  Ricerca, Catalogo, Context Bridge e manutenzione funzionano anche senza.</p>
                <Button className="mt-4" variant="primary" onClick={() => nav("/ai")}>Configura un modello</Button>
              </div>
            )}
            {messages.length === 0 && !streaming && !noModel && (
              <div className="py-6">
                <p className="font-display-italic text-[22px] text-muted">Cosa cerchi nel castello?</p>
                <div className="mt-5 flex flex-wrap gap-2">
                  {EXAMPLES.map((q) => <button key={q} onClick={() => send({ question: q })} disabled={busy}
                    className="cursor-pointer rounded-full border border-line px-3 py-1.5 text-[13px] text-muted transition-colors hover:border-line-strong hover:text-fg">{q}</button>)}
                </div>
              </div>
            )}
            <div className="space-y-8">
              {messages.map((m, i) => m.role === "user" ? (
                <UserBubble key={i} m={m} editing={editing === i} onEdit={() => setEditing(i)} onCancel={() => setEditing(null)}
                  onSave={(q) => send({ question: q, edit_index: i })} busy={busy} />
              ) : (
                <Answer key={i} m={m} selected={shownSourcesIdx === i && !streaming} onSelect={() => setFocusMsg(i)}
                  onCite={(n) => { setFocusMsg(i); setActiveCite(n); }} last={i === messages.length - 1}
                  onRegenerate={() => send({ regenerate: true })} onFollow={(q) => send({ question: q })} busy={busy} />
              ))}
              {streaming && <Answer m={streaming} streaming selected onSelect={() => {}} onCite={setActiveCite} last={false} onRegenerate={() => {}} onFollow={() => {}} busy />}
              {busy && !streaming && <p className="flex items-center gap-2 text-[13px] text-subtle"><Spinner /> Callimaco cerca nell'archivio…</p>}
              {err && <ErrorBox message={err} />}
            </div>
            <div ref={bottom} />
          </div>
        </div>

        <form className="border-t border-line px-6 py-4" onSubmit={(e) => { e.preventDefault(); send({ question: input }); }}>
          <div className="mx-auto max-w-[46rem]">
            <div className="relative">
              <Textarea value={input} onChange={(e) => setInput(e.target.value)} rows={2} placeholder="Chiedi a Callimaco…" aria-label="Domanda"
                className="font-read min-h-[60px] resize-none pr-14 text-[17px]"
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send({ question: input }); } }} />
              {busy
                ? <Button type="button" size="icon" className="absolute bottom-2.5 right-2.5" onClick={() => abort.current?.abort()} aria-label="Interrompi"><Square className="size-3.5" /></Button>
                : <Button type="submit" size="icon" variant="primary" className="absolute bottom-2.5 right-2.5" disabled={!input.trim() || !!noModel} aria-label="Invia"><ArrowUp className="size-4" /></Button>}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px] text-subtle">
              <label className="flex items-center gap-1.5">Parla con
                <Select value={agent} onChange={(e) => setAgent(e.target.value)} className="h-7 text-[12px]" aria-label="Abitante che risponde">
                  <option value="">Callimaco</option>
                  <option value="auto">Callimaco, che può passare la domanda a uno specialista</option>
                  {(Object.keys(AGENT_LOOK) as AgentId[]).filter((k) => k !== "callimaco").map((k) =>
                    <option key={k} value={k}>{AGENT_LOOK[k].name}, {AGENT_LOOK[k].title.toLowerCase()}</option>)}
                </Select>
              </label>
              <label className="flex items-center gap-1.5">Cerca in
                <Select value={scope} onChange={(e) => setScope(e.target.value)} className="h-7 text-[12px]" aria-label="Ambito della ricerca">
                  {Object.entries(scopes).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </Select>
              </label>
              {active && <span className="flex items-center gap-1">{active.local ? <HardDrive className="size-3" /> : <Globe className="size-3" />}{active.label}</span>}
              <span className="ml-auto flex items-center gap-1"><CornerDownLeft className="size-3" /> invia · Maiusc+Invio a capo</span>
            </div>
          </div>
        </form>
      </section>

      {/* sources */}
      <aside className="hidden min-h-0 overflow-y-auto border-l border-line bg-deep/30 lg:block">
        <SourcePanel msg={panelMsg} active={activeCite} onPick={setActiveCite} />
      </aside>
      <div className="lg:hidden" />
      {void reloadStatus}
    </div>
  );
}

function ModeBadge({ status }: { status: AIStatus | null }) {
  if (!status) return null;
  const tone = status.mode === "local" ? "ok" : status.mode === "assisted" ? "warn" : "info";
  return <Link to="/ai" title={status.mode_info[status.mode]}><Badge tone={tone as any}>Modalità {MODE_LABEL[status.mode].toLowerCase()}</Badge></Link>;
}

function UserBubble({ m, editing, onEdit, onCancel, onSave, busy }: { m: ChatMessage; editing: boolean; onEdit: () => void; onCancel: () => void; onSave: (q: string) => void; busy: boolean }) {
  const [text, setText] = useState(m.content);
  useEffect(() => setText(m.content), [m.content, editing]);
  if (editing) return (
    <div className="ml-auto max-w-[85%] space-y-2">
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} autoFocus />
      <div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={onCancel}>Annulla</Button><Button size="sm" variant="primary" onClick={() => onSave(text)}>Invia di nuovo</Button></div>
    </div>
  );
  return (
    <div className="group ml-auto flex max-w-[85%] items-start justify-end gap-2">
      {!busy && <button onClick={onEdit} className="mt-2 cursor-pointer rounded p-1 text-subtle opacity-0 hover:text-fg group-hover:opacity-100 focus:opacity-100" title="Modifica la domanda" aria-label="Modifica la domanda"><Pencil className="size-3.5" /></button>}
      <p className="rounded-[10px] rounded-br-[3px] bg-elevated px-4 py-2.5 text-[14.5px] leading-relaxed whitespace-pre-wrap">{m.content}</p>
    </div>
  );
}

function Answer({ m, streaming, selected, onSelect, onCite, last, onRegenerate, onFollow, busy }: {
  m: ChatMessage; streaming?: boolean; selected: boolean; onSelect: () => void; onCite: (n: number) => void; last: boolean;
  onRegenerate: () => void; onFollow: (q: string) => void; busy: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const text = streaming ? visibleAnswer(m.content) : m.content;
  const who = m.agent && AGENT_LOOK[m.agent.id as AgentId];
  return (
    <motion.article initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} onClick={onSelect}
      className={cn("rounded-[6px] border-l-2 pl-5 transition-colors", selected ? "border-accent/60" : "border-transparent")}>
      {m.agent && (
        <p className="mb-2 flex items-center gap-2 text-[12.5px] text-muted">
          <span className="size-2.5 rounded-full" style={{ background: who?.color }} aria-hidden />
          Risponde <Link to={`/residents/${m.agent.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-fg hover:underline">{m.agent.name}, {m.agent.title.toLowerCase()}</Link>
          {m.delegated_by && <span className="text-subtle">· domanda affidata da Callimaco</span>}
        </p>
      )}
      {m.grounded === false && (
        <p className="mb-3 rounded-[5px] bg-warn/10 px-3 py-2 text-[12.5px] text-warn">Callimaco non ha trovato fonti pertinenti nell'archivio: la risposta non si basa sui tuoi documenti, trattala come incerta.</p>
      )}
      <div className="prose prose-answer font-read text-[17px] leading-[1.65]">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
          a: ({ href, children }) => {
            const c = href?.match(/^#cite-(\d+)$/);
            if (c) return <button type="button" onClick={(e) => { e.stopPropagation(); onCite(Number(c[1])); }}
              className="cite mx-0.5 cursor-pointer rounded-[3px] bg-accent/12 px-1 font-sans text-[11.5px] font-medium text-accent align-[2px] hover:bg-accent/25"
              aria-label={`Fonte ${c[1]}`}>{c[1]}</button>;
            return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
          },
        }}>{linkCitations(text)}</ReactMarkdown>
        {streaming && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-accent/60 align-middle" />}
      </div>
      {!streaming && (
        <>
          {!!m.invalid_citations?.length && <p className="mt-2 text-[12px] text-subtle">{m.invalid_citations.length === 1 ? "Rimossa una citazione che non corrispondeva" : `Rimosse ${m.invalid_citations.length} citazioni che non corrispondevano`} a nessuna fonte fornita.</p>}
          {!!m.places?.length && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-[12.5px]">
              <span className="flex items-center gap-1 text-subtle"><MapPin className="size-3.5" /> Nel castello:</span>
              {m.places.map((p) => (
                <Link key={`${p.kind}-${p.structure}-${p.room ?? ""}-${p.shelf ?? ""}`} to={placeUrl(p)} onClick={(e) => e.stopPropagation()}
                  title={`Portami qui: ${p.path.join(" → ")}`}
                  className="rounded-full border border-line px-3 py-1 text-muted transition-colors hover:border-accent hover:text-accent">
                  {p.path.join(" → ")}{p.count !== undefined ? ` (${p.count})` : ""}
                </Link>
              ))}
            </div>
          )}
          {!!m.followups?.length && (
            <div className="mt-4 flex flex-wrap gap-2">
              {m.followups.map((q) => <button key={q} disabled={busy} onClick={(e) => { e.stopPropagation(); onFollow(q); }}
                className="cursor-pointer rounded-full border border-line px-3 py-1 text-[12.5px] text-muted hover:border-line-strong hover:text-fg">{q}</button>)}
            </div>
          )}
          <div className="mt-3 flex items-center gap-3 text-[11.5px] text-subtle">
            <span className="flex items-center gap-1">{m.external ? <Globe className="size-3" /> : <HardDrive className="size-3" />}{m.provider} · {m.model}</span>
            <span>{m.sources?.length ?? 0} fonti, {m.cited?.length ?? 0} citate</span>
            <button className="flex cursor-pointer items-center gap-1 hover:text-fg" onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
              {copied ? <Check className="size-3" /> : <Copy className="size-3" />} {copied ? "Copiata" : "Copia"}</button>
            {last && !busy && <button className="flex cursor-pointer items-center gap-1 hover:text-fg" onClick={(e) => { e.stopPropagation(); onRegenerate(); }}><RefreshCw className="size-3" /> Rigenera</button>}
          </div>
        </>
      )}
    </motion.article>
  );
}

function SourcePanel({ msg, active, onPick }: { msg: ChatMessage | null; active: number | null; onPick: (n: number) => void }) {
  const refs = useRef<Record<number, HTMLDivElement | null>>({});
  useEffect(() => { if (active) refs.current[active]?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [active]);
  const sources: Source[] = msg?.sources ?? [];
  return (
    <div className="p-5">
      <h2 className="font-display text-[22px]">Le fonti</h2>
      <p className="mt-1 text-[12px] leading-relaxed text-subtle">I passaggi consegnati al modello per questa risposta, con il motivo per cui sono stati scelti.</p>
      <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-subtle" aria-label="Affidabilità delle fonti">
        {TRUST.map((t) => <li key={t.key} title={t.help} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: t.tone }} />{t.label}</li>)}
      </ul>
      {!msg && <p className="mt-6 text-[13px] text-subtle">Fai una domanda: qui vedrai da quali documenti nasce la risposta.</p>}
      {msg && sources.length === 0 && <p className="mt-6 text-[13px] text-subtle">Nessun documento pertinente trovato.</p>}
      {!!msg?.withheld && <p className="mt-3 text-[12px] text-warn">{msg.withheld} passaggi privati o oltre il limite non sono stati inviati.</p>}
      <div className="mt-4 space-y-3">
        <AnimatePresence initial={false}>
          {sources.map((s) => {
            const cited = msg?.cited?.includes(s.n);
            return (
              <motion.div key={s.chunk_id} ref={(el) => { refs.current[s.n] = el; }} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                onClick={() => onPick(s.n)}
                className={cn("cursor-pointer rounded-[5px] border p-3 transition-colors bg-parchment",
                  active === s.n ? "border-accent/70" : "border-line hover:border-line-strong", !cited && msg?.cited && "opacity-75")}>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[11px] text-accent">[{s.n}]</span>
                  <Link to={docUrl(s.doc_id)} onClick={(e) => e.stopPropagation()} className="font-display min-w-0 flex-1 truncate text-[16px] hover:underline">{s.title}</Link>
                  <BookOpen className="size-3 text-subtle" />
                </div>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-subtle">
                  <span className="flex items-center gap-1 font-medium" style={{ color: trustOf(s).tone }} title={trustOf(s).help}><span className="size-1.5 rounded-full" style={{ background: trustOf(s).tone }} />{trustOf(s).label}</span>
                  {towerByKey(s.tower) && <span className="flex items-center gap-1"><span className="size-1.5 rounded-full" style={{ background: towerByKey(s.tower)!.hue }} />{towerByKey(s.tower)!.short}</span>}
                  <span>{label.type(s.type ?? "note")}{s.heading ? ` · ${s.heading}` : ""}</span>
                </p>
                {s.location?.room && (
                  <Link to={placeUrl({ structure: s.location.structure, room: s.location.room, shelf: s.location.shelf, doc: s.doc_id })} onClick={(e) => e.stopPropagation()}
                    className="mt-1 flex items-center gap-1 text-[11px] text-subtle hover:text-accent" title="Vai allo scaffale nel castello">
                    <MapPin className="size-3" />{[s.location.structure_name, s.location.floor_name, s.location.room_name, s.location.shelf_name].filter(Boolean).join(" → ")}
                  </Link>
                )}
                <p className={cn("font-read mt-2 text-[13.5px] leading-relaxed text-muted", active === s.n ? "" : "line-clamp-4")}>{s.text}</p>
                <p className="mt-2 text-[11px] text-subtle">Perché: {s.reasons.join("; ") || "pertinente"}{cited ? " · citata nella risposta" : msg?.cited ? " · non citata" : ""}</p>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
