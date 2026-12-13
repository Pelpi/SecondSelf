// Shared pieces for the inhabitants: portrait, notice card (with the owner's actions), job row, polling.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, BookOpenCheck, Check, ChevronDown, ChevronRight, CircleSlash, Lightbulb, ListPlus, Loader2, MessageCircleQuestion, RotateCcw, Search, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { docUrl } from "../lib/api";
import { AGENT_LOOK, KIND_LABEL, residents, STATUS_LABEL, STATUS_TONE, TRIGGER_LABEL, type AgentId, type DocRef, type Job, type Notice } from "../lib/residents";
import { useToast } from "../lib/toast";
import { dataChanged } from "../lib/useApi";
import { cn, formatStamp } from "../lib/utils";
import { Badge, Button, Select, Spinner } from "./ui";

/** A small painted bust in the inhabitant's colours; each one carries the tool of its trade. */
export function ResidentPortrait({ id, size = 56, working = false, className }: { id: AgentId; size?: number; working?: boolean; className?: string }) {
  const look = AGENT_LOOK[id] ?? AGENT_LOOK.callimaco;
  const skin = { callimaco: "#e6c6a4", archivist: "#f0d2b6", cartographer: "#c99a74", inventor: "#e9c09c", chronicler: "#d8ae8a", researcher: "#f2d6bf" }[id];
  const hair = { callimaco: "#d9d4cc", archivist: "#3a2a22", cartographer: "#5a3b26", inventor: "#2b1d18", chronicler: "#8d8478", researcher: "#7a4a2a" }[id];
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={cn("shrink-0", className)} role="img" aria-label={`${look.name}, ${look.title}`}>
      <circle cx="32" cy="32" r="31" fill="var(--parchment)" stroke="var(--line)" />
      <clipPath id={`pc-${id}`}><circle cx="32" cy="32" r="30.5" /></clipPath>
      <g clipPath={`url(#pc-${id})`}>
        <path d="M8 66 L14 44 Q32 34 50 44 L56 66 Z" fill={look.color} />
        <path d="M27 40 L32 50 L37 40" fill="none" stroke={look.accent} strokeWidth="2.2" strokeLinejoin="round" />
        <rect x="28.5" y="33" width="7" height="7" rx="2" fill={skin} />
        <ellipse cx="32" cy="27" rx="9.5" ry="10.5" fill={skin} />
        {id === "callimaco" && <><path d="M22.5 26 Q32 12 41.5 26 Q41 17 32 15.5 Q23 17 22.5 26Z" fill={hair} /><path d="M25 31 Q32 45 39 31 Q36 35 32 35 Q28 35 25 31Z" fill={hair} /></>}
        {id === "archivist" && <><path d="M22 28 Q21 14 32 15 Q43 14 42 28 Q40 20 32 19.5 Q24 20 22 28Z" fill={hair} /><circle cx="28.3" cy="27.5" r="2.7" fill="none" stroke="#2a2a2a" strokeWidth="1.1" /><circle cx="35.7" cy="27.5" r="2.7" fill="none" stroke="#2a2a2a" strokeWidth="1.1" /><path d="M31 27.5h2" stroke="#2a2a2a" strokeWidth="1.1" /></>}
        {id === "cartographer" && <><path d="M21.5 25 Q24 15 32 15.5 Q40 15 42.5 25 L40 22 Q32 18 24 22Z" fill={hair} /><path d="M20 21 Q32 14 44 21 L44 23 Q32 18 20 23Z" fill={look.accent} /><rect x="44" y="44" width="6" height="18" rx="3" fill={look.accent} transform="rotate(-20 47 53)" /></>}
        {id === "inventor" && <><path d="M22 30 Q20 15 32 15 Q44 15 42 30 Q41 21 32 20 Q23 21 22 30Z" fill={hair} /><rect x="23" y="18.5" width="18" height="4.5" rx="2.2" fill="#3a3a3a" /><circle cx="28" cy="20.7" r="2.6" fill="#9fc6d6" stroke="#3a3a3a" /><circle cx="36" cy="20.7" r="2.6" fill="#9fc6d6" stroke="#3a3a3a" /></>}
        {id === "chronicler" && <><path d="M22.5 25 Q22 16 32 16 Q42 16 41.5 25 Q38 19.5 32 20 Q26 19.5 22.5 25Z" fill={hair} /><path d="M46 62 L52 38 Q54 36 53 40 L48 62Z" fill="#f4efe6" stroke="#8a7a66" strokeWidth="0.8" /></>}
        {id === "researcher" && <><path d="M21.5 32 Q19 14 32 14.5 Q45 14 42.5 32 Q41 21 32 20 Q23 21 21.5 32Z" fill={hair} /><circle cx="47" cy="50" r="5.5" fill="none" stroke={look.accent} strokeWidth="2.2" /><path d="M43 54 L39 59" stroke={look.accent} strokeWidth="2.4" strokeLinecap="round" /></>}
        <circle cx="28.5" cy="27.8" r="0.95" fill="#2b2420" /><circle cx="35.5" cy="27.8" r="0.95" fill="#2b2420" />
      </g>
      {working && <circle cx="53" cy="11" r="5" fill="var(--accent)" stroke="var(--parchment)" strokeWidth="2"><animate attributeName="opacity" values="1;0.35;1" dur="1.6s" repeatCount="indefinite" /></circle>}
    </svg>
  );
}

export function AgentName({ id, className }: { id: AgentId | null | undefined; className?: string }) {
  if (!id) return null;
  const a = AGENT_LOOK[id];
  return <Link to={`/residents/${id}`} className={cn("hover:underline", className)}>{a?.name ?? id}<span className="text-subtle">, {a?.title.toLowerCase()}</span></Link>;
}

export function DocChips({ docs, max = 6 }: { docs?: DocRef[]; max?: number }) {
  if (!docs?.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {docs.slice(0, max).map((d) => (
        <Link key={d.id} to={docUrl(d.id)} onClick={(e) => e.stopPropagation()}
          className="max-w-[16rem] truncate rounded-[4px] border border-line bg-surface px-2 py-0.5 text-[12px] text-muted transition-colors hover:border-line-strong hover:text-fg">
          {d.title}
        </Link>
      ))}
      {docs.length > max && <span className="text-[12px] text-subtle">+{docs.length - max}</span>}
    </div>
  );
}

const KIND_ICON: Record<string, typeof Lightbulb> = { discovery: Search, rediscovery: BookOpenCheck, opportunity: Lightbulb };

/** One proposal on the board: why, from what, which documents, known vs hypothesis, next step, and the owner's choices. */
export function NoticeCard({ n, onChange, projects }: { n: Notice; onChange: () => void; projects?: { id: string; title: string }[] }) {
  const toast = useToast();
  const [open, setOpen] = useState(n.kind !== "council");
  const [busy, setBusy] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [project, setProject] = useState("");
  const d = n.data ?? {};
  const Icon = KIND_ICON[n.kind];
  const quest = n.board === "quest";
  const closed = !["new", "seen"].includes(n.status);
  const act = async (action: string, extra?: string) => {
    setBusy(action);
    try {
      const out = await residents.act(n.id, action, extra);
      const msg: Record<string, string> = {
        accept: out.document ? "Accettata: il documento è stato aggiornato." : "Accettata.", reject: "Rifiutata: non verrà riproposta.",
        archive: "Archiviata.", to_quest: "Aggiunta alle attività suggerite.", deepen: "Approfondimento in preparazione.",
        link_project: "Collegata al progetto.", done: "Segnata come fatta.", reopen: "Riaperta.",
      };
      if (msg[action]) toast({ text: msg[action], tone: "ok" });
      if (out.document) dataChanged();
      setLinking(false);
      onChange();
    } catch (e) {
      toast({ text: (e as Error).message, tone: "error" });
    } finally {
      setBusy(null);
    }
  };
  useEffect(() => { if (open && n.status === "new" && !quest) residents.act(n.id, "seen").catch(() => {}); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const deepened = d.deepened;
  return (
    <article className={cn("rounded-[6px] border bg-surface transition-colors", n.status === "new" ? "border-accent/40" : "border-line", closed && "opacity-75")}>
      <button className="flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {n.agent ? <ResidentPortrait id={n.agent} size={34} /> : null}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 text-[11.5px] text-subtle">
            {Icon && <Icon className="size-3.5 text-accent" />}
            <span className="font-medium text-muted">{KIND_LABEL[n.kind] ?? n.kind}</span>
            {n.agent && <span>· {AGENT_LOOK[n.agent]?.name}</span>}
            <span>· {formatStamp(n.created)}</span>
            {n.status === "new" && <Badge tone="accent">Nuovo</Badge>}
            {closed && <Badge>{({ accepted: "Accettata", rejected: "Rifiutata", archived: "Archiviata", converted: "Diventata attività", done: "Fatta" } as Record<string, string>)[n.status] ?? n.status}</Badge>}
            {typeof n.confidence === "number" && <span title="Affidabilità stimata dai dati che l'hanno generata">· affidabilità {Math.round(n.confidence * 100)}%</span>}
          </span>
          <span className="mt-0.5 block font-display text-[19px] leading-snug">{n.title}</span>
        </span>
        {open ? <ChevronDown className="mt-1 size-4 text-subtle" /> : <ChevronRight className="mt-1 size-4 text-subtle" />}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }} className="overflow-hidden">
            <div className="space-y-3 border-t border-line px-4 py-3 text-[13.5px] leading-relaxed">
              {n.body && <p className="text-fg/90">{n.body}</p>}
              {(d.reason || d.generated_by) && (
                <p className="text-[12.5px] text-muted"><span className="font-medium">Perché:</span> {d.reason ?? "—"}
                  {d.generated_by && <span className="text-subtle"> · generata da {d.generated_by}</span>}</p>
              )}
              {!!d.known?.filter(Boolean).length && (
                <div><p className="text-[12px] font-medium text-muted">Cosa è noto</p>
                  <ul className="mt-0.5 list-disc pl-5 text-[13px]">{d.known.filter(Boolean).map((k: string, i: number) => <li key={i}>{k}</li>)}</ul></div>
              )}
              {!!d.hypotheses?.filter(Boolean).length && (
                <div><p className="text-[12px] font-medium text-muted">Ipotesi, da verificare</p>
                  <ul className="mt-0.5 list-disc pl-5 text-[13px] italic text-muted">{d.hypotheses.filter(Boolean).map((k: string, i: number) => <li key={i}>{k}</li>)}</ul></div>
              )}
              {d.path?.steps && (
                <ol className="list-decimal space-y-1 pl-5 text-[13px]">
                  {d.path.steps.map((s: { title: string; why: string; documents: DocRef[] }, i: number) => (
                    <li key={i}><span className="font-medium">{s.title}</span> <span className="text-muted">{s.why}</span><div className="mt-1"><DocChips docs={s.documents} /></div></li>
                  ))}
                </ol>
              )}
              {d.path?.questions?.length > 0 && <p className="text-[12.5px] text-muted"><span className="font-medium">Domande di verifica:</span> {d.path.questions.join(" · ")}</p>}
              {d.next_step && <p className="text-[13px]"><span className="font-medium text-accent">Prossimo passo:</span> {d.next_step}</p>}
              <DocChips docs={d.documents} />
              {d.report && <Link to={n.kind === "council" ? "/council" : `/chronicles?r=${d.report}`} className="inline-block text-[12.5px] text-accent hover:underline">Apri {n.kind === "council" ? "il Consiglio" : "la cronaca"}</Link>}
              {d.organize_candidate && d.proposal && (
                <p className="rounded-[4px] bg-elevated/60 px-3 py-2 text-[12.5px] text-muted">
                  Modifiche proposte: {Object.entries(d.proposal).map(([k, v]) => `${({ type: "tipo", category: "categoria", tags: "tag", title: "titolo" } as Record<string, string>)[k] ?? k}: ${Array.isArray(v) ? v.join(", ") : v}`).join(" · ")}
                </p>
              )}
              {deepened && (
                <div className="rounded-[4px] border border-line bg-parchment px-3 py-2">
                  <p className="text-[12px] font-medium text-muted">Approfondimento {deepened.generated_by ? `(${deepened.generated_by})` : "(strumenti locali)"}</p>
                  {deepened.text ? <p className="mt-1 whitespace-pre-line text-[13px]">{deepened.text}</p>
                    : <p className="mt-1 text-[12.5px] text-muted">{deepened.model_note ?? "Nessun modello disponibile."}</p>}
                  {deepened.neighbours?.length > 0 && <div className="mt-2"><p className="text-[11.5px] text-subtle">Documenti vicini nel grafo</p><DocChips docs={deepened.neighbours} /></div>}
                </div>
              )}
              {!closed && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {quest ? (
                    <>
                      <Button size="sm" variant="primary" disabled={!!busy} onClick={() => act("done")}>{busy === "done" ? <Spinner /> : <Check className="size-3.5" />} Fatta</Button>
                      <Button size="sm" disabled={!!busy} onClick={() => act("reject")}><X className="size-3.5" /> Non mi interessa</Button>
                    </>
                  ) : (
                    <>
                      {(d.candidate || d.organize_candidate || n.kind === "opportunity") ? (
                        <Button size="sm" variant="primary" disabled={!!busy} onClick={() => act("accept")}
                          title={n.kind === "opportunity" ? "Collega l'idea al progetto" : d.candidate ? "Registra il collegamento nel documento" : "Applica la catalogazione proposta"}>
                          {busy === "accept" ? <Spinner /> : <Check className="size-3.5" />} Accetta</Button>
                      ) : (
                        <Button size="sm" variant="primary" disabled={!!busy} onClick={() => act("accept")}>{busy === "accept" ? <Spinner /> : <Check className="size-3.5" />} Presa in carico</Button>
                      )}
                      <Button size="sm" disabled={!!busy} onClick={() => act("reject")}><X className="size-3.5" /> Rifiuta</Button>
                      {!!d.documents?.length && <Button size="sm" disabled={!!busy} onClick={() => act("deepen")}>{busy === "deepen" ? <Spinner /> : <MessageCircleQuestion className="size-3.5" />} Approfondisci</Button>}
                      <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => act("to_quest")}><ListPlus className="size-3.5" /> Rendi attività</Button>
                      {!!d.documents?.length && projects && projects.length > 0 && (linking ? (
                        <span className="flex items-center gap-1.5">
                          <Select value={project} onChange={(e) => setProject(e.target.value)} className="h-7 max-w-[14rem] text-[12px]" aria-label="Progetto da collegare">
                            <option value="">Scegli un progetto…</option>
                            {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                          </Select>
                          <Button size="sm" disabled={!project || !!busy} onClick={() => act("link_project", project)}>Collega</Button>
                        </span>
                      ) : <Button size="sm" variant="ghost" onClick={() => setLinking(true)}>Collega a un progetto</Button>)}
                      <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => act("archive")}><Archive className="size-3.5" /> Archivia</Button>
                    </>
                  )}
                  {d.documents?.[0] && (
                    <Link to={`/assistant?agent=${n.agent ?? ""}&q=${encodeURIComponent(`Parlami di questa proposta: ${n.title}`)}`}
                      className="ml-auto text-[12.5px] text-accent hover:underline">Chiedi a {AGENT_LOOK[n.agent ?? "callimaco"]?.name}</Link>
                  )}
                </div>
              )}
              {closed && n.status !== "converted" && (
                <Button size="sm" variant="ghost" onClick={() => act("reopen")}><RotateCcw className="size-3.5" /> Riapri</Button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}

export function JobRow({ j, onChange, showAgent = true }: { j: Job; onChange?: () => void; showAgent?: boolean }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); onChange?.(); } catch (e) { toast({ text: (e as Error).message, tone: "error" }); }
  };
  const res = j.result;
  return (
    <div className="border-b border-line last:border-0">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-[13px]">
        <button className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {j.status === "running" ? <Loader2 className="size-3.5 animate-spin text-accent" /> : open ? <ChevronDown className="size-3.5 text-subtle" /> : <ChevronRight className="size-3.5 text-subtle" />}
          {showAgent && <span className="text-muted">{AGENT_LOOK[j.agent]?.name}</span>}
          <span className="truncate">{j.description}</span>
        </button>
        <span className="text-[11.5px] text-subtle">{TRIGGER_LABEL[j.trigger] ?? j.trigger} · {formatStamp(j.finished ?? j.started ?? j.created)}</span>
        <Badge tone={STATUS_TONE[j.status]}>{STATUS_LABEL[j.status]}</Badge>
        {(j.status === "queued" || j.status === "running") && <Button size="sm" variant="ghost" onClick={() => run(() => residents.cancel(j.id))}><CircleSlash className="size-3.5" /> Annulla</Button>}
        {(j.status === "failed" || j.status === "cancelled") && <Button size="sm" variant="ghost" onClick={() => run(() => residents.retry(j.id))}><RotateCcw className="size-3.5" /> Riprova</Button>}
      </div>
      {open && (
        <div className="space-y-2 px-4 pb-3 pl-10 text-[12.5px] text-muted">
          {j.progress?.text && <p>{j.progress.text}</p>}
          {j.error && <p className="text-danger">{j.error}</p>}
          {res?.model_note && <p className="italic">{res.model_note}</p>}
          <p className="text-subtle">
            {j.model ? `Modello: ${j.model}` : "Solo strumenti locali (nessun modello)"}
            {typeof j.confidence === "number" && ` · affidabilità ${Math.round(j.confidence * 100)}%`}
            {j.documents?.length ? ` · ${j.documents.length} documenti consultati` : ""}
            {j.attempts > 1 ? ` · ${j.attempts} tentativi` : ""}
          </p>
          {res?.sections?.map((s) => (
            <div key={s.key}>
              <p className="font-medium text-fg/80">{s.title} <span className="text-subtle">({s.total ?? s.items.length})</span></p>
              <ul className="mt-0.5 space-y-1">
                {s.items.slice(0, 5).map((it, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-fg/90">{it.title}</span><span className="text-subtle">{it.why}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Poll while the inhabitants have work queued or running (the queue runs in the backend, not in the page). */
export function usePoll(busy: boolean, reload: () => void, ms = 2500) {
  useEffect(() => {
    if (!busy) return;
    const iv = setInterval(() => { if (document.visibilityState === "visible") reload(); }, ms);
    return () => clearInterval(iv);
  }, [busy, reload, ms]);
}
