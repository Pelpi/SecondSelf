import { DocAI } from "../components/DocAI";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  Archive, ArchiveRestore, ArrowLeft, ArrowRight, BookOpen, Columns2, Copy, Eye, History, Link2, Maximize2,
  Minimize2, PanelRightClose, PanelRightOpen, Pencil, Plus, Star, Trash2, X,
} from "lucide-react";
import { api, ApiError, docUrl, type Doc, type DocSummary } from "../lib/api";
import { label, t } from "../lib/i18n";
import { ORIGIN_LABEL, allBuildings, towerByKey } from "../lib/towers";
import { useCastle } from "../lib/castle";
import { useMeta } from "../lib/meta";
import { useCrumbs, useShell } from "../lib/shell";
import { roomOf, shelfMark } from "../lib/rooms";
import { useToast } from "../lib/toast";
import { VT_TITLE } from "../lib/transition";
import { TypeIcon } from "../lib/types";
import { dataChanged, useApi } from "../lib/useApi";
import { cn, daysUntil, formatDate, formatStamp } from "../lib/utils";
import { headingsOf, Markdown } from "../components/Markdown";
import {
  Badge, Button, ConfidenceBadge, ConfirmDialog, ErrorBox, Input, Kbd, Loading, Modal, ProgressBar,
  Segmented, Select, StatusBadge, Tag, TagEditor, Textarea,
} from "../components/ui";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// -- editor --------------------------------------------------------------------------

function Editor({ doc, onDone, focus }: { doc: Doc; onDone: (d?: Doc) => void; focus: boolean }) {
  const [title, setTitle] = useState(doc.title);
  const [body, setBody] = useState(doc.body);
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState<"write" | "split" | "preview">(() => (localStorage.getItem("ss-editor-mode") as "write") ?? "write");
  const [err, setErr] = useState<{ msg: string; copy?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const dirty = title !== doc.title || body !== doc.body;
  const saveRef = useRef<() => void>(() => {});

  useEffect(() => { localStorage.setItem("ss-editor-mode", mode); }, [mode]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const save = async () => {
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      const updated = await api.update(doc.id, {
        base_hash: doc.hash, frontmatter: { ...doc.frontmatter, title: title.trim() || doc.title }, body,
        change_reason: reason || undefined,
      });
      dataChanged();
      onDone(updated);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setErr({ msg: e.message, copy: e.body?.saved_copy });
      else setErr({ msg: errMsg(e) });
    } finally { setBusy(false); }
  };
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); saveRef.current(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const insert = (before: string, after = "") => {
    const ta = document.getElementById("doc-body") as HTMLTextAreaElement | null;
    if (!ta) return;
    const { selectionStart: s, selectionEnd: e } = ta;
    const next = body.slice(0, s) + before + body.slice(s, e) + after + body.slice(e);
    setBody(next);
    requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(s + before.length, e + before.length); });
  };

  // The page scrolls, not the textarea: it grows with its content.
  useEffect(() => {
    const ta = document.getElementById("doc-body") as HTMLTextAreaElement | null;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.max(ta.scrollHeight, window.innerHeight * 0.6)}px`;
  }, [body, mode]);

  const textarea = (
    <Textarea id="doc-body" value={body} onChange={(e) => setBody(e.target.value)} spellCheck
      aria-label="Contenuto Markdown"
      onKeyDown={(e) => {
        if (e.key === "Tab") { e.preventDefault(); insert("  "); }
      }}
      className="font-read flex-1 resize-none overflow-hidden border-0 bg-transparent px-0 text-[17px] leading-[1.75] focus:ring-0" />
  );

  return (
    <div>
      <div className={cn("sticky z-20 -mx-8 mb-8 flex flex-wrap items-center gap-2 border-b border-line bg-bg/90 px-8 py-2 backdrop-blur", focus ? "top-0" : "top-12")}>
        <Segmented value={mode} onChange={setMode} options={[
          { value: "write", label: <><Pencil className="size-3" /> Scrivi</> },
          { value: "split", label: <><Columns2 className="size-3" /> Affiancato</> },
          { value: "preview", label: <><Eye className="size-3" /> Anteprima</> },
        ]} />
        <div className="hidden items-center gap-0.5 md:flex">
          {[["## ", "", "Titolo"], ["**", "**", "Grassetto"], ["- [ ] ", "", "Attività"], ["| Colonna | Colonna |\n| --- | --- |\n| ", " |  |", "Tabella"], ["```\n", "\n```", "Codice"], ["[[", "]]", "Collegamento interno"]].map(([b, a, l]) => (
            <button key={l} type="button" onClick={() => insert(b, a)} className="h-7 rounded-[5px] px-2 text-[12px] text-muted transition-colors hover:bg-elevated hover:text-fg cursor-pointer">{l}</button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {dirty && <span className="text-[11px] text-warn">Modifiche non salvate</span>}
          <Button variant="ghost" onClick={() => (dirty ? setConfirmLeave(true) : onDone())}>{t().common.cancel}</Button>
          <Button variant="primary" onClick={save} disabled={busy}>{busy ? "Salvataggio…" : <>{t().common.save} <Kbd>Ctrl S</Kbd></>}</Button>
        </div>
      </div>
      {err && <div className="mb-4 space-y-2"><ErrorBox message={err.msg} />{err.copy && <p className="text-[12px] text-muted">La tua versione è stata conservata in <code className="font-mono">{err.copy}</code>. Ricarica il documento per vedere la versione attuale, poi riporta le tue modifiche.</p>}</div>}
      <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Titolo"
        className={cn("font-display mx-auto mb-6 block w-full bg-transparent text-[42px] leading-tight outline-none placeholder:text-subtle", mode !== "split" && "max-w-[42rem]")} placeholder="Titolo" />
      <div className={cn("flex gap-8", mode === "split" ? "flex-row" : "flex-col")}>
        {mode !== "preview" && <div className={cn("flex flex-col", mode === "split" ? "w-1/2" : "mx-auto w-full max-w-[42rem]")}>{textarea}</div>}
        {mode !== "write" && (
          <div className={cn(mode === "split" ? "w-1/2 border-l border-line pl-8" : "mx-auto w-full max-w-[42rem]", "min-h-[62vh]")}>
            <Markdown text={body} docPath={doc.path} />
          </div>
        )}
      </div>
      <div className="mx-auto mt-6 max-w-[42rem]">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo della modifica (facoltativo, resta nello storico)" />
        <p className="mt-2 text-[11px] text-subtle">Markdown: tabelle, checklist (<code>- [ ]</code>), blocchi di codice. Link interni: <code>[[id-documento]]</code>. Tipo, stato, tag e collegamenti si modificano dal pannello del documento.</p>
      </div>
      <ConfirmDialog open={confirmLeave} onClose={() => setConfirmLeave(false)} title="Scartare le modifiche?"
        message="Le modifiche non salvate a questo documento andranno perse." confirmLabel="Scarta modifiche" danger
        onConfirm={() => onDone()} />
    </div>
  );
}

// -- side panel blocks --------------------------------------------------------------------

function PanelSection({ title, children, action }: { title: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="border-b border-line pb-5 last:border-0">
      <div className="mb-2.5 flex items-center justify-between">
        <h3 className="font-display text-[19px] leading-none text-fg">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function MetaRow({ k, children }: { k: string; children: ReactNode }) {
  return <div className="flex min-h-7 items-center justify-between gap-3"><span className="shrink-0 text-subtle">{k}</span><div className="min-w-0 text-right">{children}</div></div>;
}

const inlineSelect = "h-7 max-w-44 border-transparent bg-transparent px-1 text-right hover:border-line focus:border-line-strong";

function RelationPicker({ doc, onDone }: { doc: Doc; onDone: (d: Doc) => void }) {
  const meta = useMeta();
  const [q, setQ] = useState("");
  const [rel, setRel] = useState("related");
  const [options, setOptions] = useState<{ id: string; title: string; type: string | null }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!q.trim()) { setOptions([]); return; }
    const h = setTimeout(async () => setOptions((await api.suggest(q)).titles.filter((x) => x.id !== doc.id)), 100);
    return () => clearTimeout(h);
  }, [q, doc.id]);
  const add = async (target: string) => {
    try { onDone(await api.relate(doc.id, target, rel)); dataChanged(); } catch (e) { setErr(errMsg(e)); }
  };
  return (
    <div className="space-y-3 p-4">
      <div className="flex gap-2">
        <Select value={rel} onChange={(e) => setRel(e.target.value)} aria-label="Tipo di relazione">
          {meta.relation_types.map((r) => <option key={r} value={r}>{label.rel(r)}</option>)}
        </Select>
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca un documento per titolo…" />
      </div>
      <p className="text-[12px] text-subtle">“{doc.title}” <b className="text-muted">{label.rel(rel)}</b> il documento che scegli.</p>
      {err && <ErrorBox message={err} />}
      <div className="max-h-72 overflow-y-auto rounded-md border border-line">
        {options.length === 0 ? <div className="px-3 py-4 text-center text-[12px] text-subtle">{q ? "Nessun documento trovato." : "Scrivi per cercare."}</div>
          : options.map((o) => (
            <button key={o.id} onClick={() => add(o.id)} className="flex w-full items-center gap-2 border-b border-line px-3 py-2 text-left text-[13px] last:border-0 hover:bg-elevated cursor-pointer">
              <TypeIcon type={o.type} size="sm" /> <span className="flex-1 truncate">{o.title}</span><Plus className="size-3.5 text-subtle" />
            </button>
          ))}
      </div>
    </div>
  );
}

// -- reading room ------------------------------------------------------------------------

const readingMinutes = (words: number) => Math.max(1, Math.round(words / 220));
const PANEL_KEY = "ss-doc-panel";

/** The body without its leading "# Title" line when that line only repeats the title shown above it. */
function bodyForReading(body: string, title: string): { text: string; offset: number } {
  const lines = body.split("\n");
  let j = 0;
  while (j < lines.length && !lines[j].trim()) j++;
  const m = /^#\s+(.+?)\s*#*\s*$/.exec(lines[j] ?? "");
  if (m && m[1].trim().toLowerCase() === title.trim().toLowerCase()) {
    return { text: lines.slice(j + 1).join("\n"), offset: -(j + 1) };
  }
  return { text: body, offset: 0 };
}

function Contents({ items, active }: { items: { level: 2 | 3; text: string; id: string }[]; active: string | null }) {
  return (
    <nav aria-label="Indice del documento">
      <ol className="space-y-0.5 border-l border-line">
        {items.map((h) => (
          <li key={h.id}>
            <a href={`#${h.id}`}
              onClick={(e) => { e.preventDefault(); document.getElementById(h.id)?.scrollIntoView({ behavior: "smooth", block: "start" }); history.replaceState(null, "", `#${h.id}`); }}
              className={cn("-ml-px block border-l py-1 text-[12.5px] leading-snug transition-colors",
                h.level === 3 ? "pl-6" : "pl-3",
                active === h.id ? "border-accent text-fg" : "border-transparent text-subtle hover:text-fg")}>
              {h.text}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Which heading the reader is in: the last one above a line a little below the top bar. */
function useActiveHeading(ids: string[]) {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    const main = document.getElementById("main");
    if (!main || ids.length === 0) return;
    const onScroll = () => {
      let cur: string | null = null;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top < 140) cur = id;
      }
      setActive(cur);
    };
    onScroll();
    main.addEventListener("scroll", onScroll, { passive: true });
    return () => main.removeEventListener("scroll", onScroll);
  }, [ids.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  return active;
}

/** Documents sharing a tag with this one and not already linked to it (real index queries). */
function useShelfNeighbours(doc: Doc | null) {
  const [items, setItems] = useState<DocSummary[]>([]);
  useEffect(() => {
    if (!doc || doc.tags.length === 0) { setItems([]); return; }
    let live = true;
    const linked = new Set([doc.id, ...doc.outgoing.map((l) => l.doc?.id), ...doc.backlinks.map((b) => b.id)]);
    Promise.all(doc.tags.slice(0, 3).map((tag) => api.library({ tag, limit: 8 }).then((r) => r.items).catch(() => [])))
      .then((lists) => {
        if (!live) return;
        const seen = new Set<string>();
        const out: DocSummary[] = [];
        for (const d of lists.flat()) {
          if (linked.has(d.id) || seen.has(d.id)) continue;
          seen.add(d.id); out.push(d);
        }
        setItems(out.slice(0, 6));
      });
    return () => { live = false; };
  }, [doc?.id, doc?.hash]); // eslint-disable-line react-hooks/exhaustive-deps
  return items;
}

function MiniDoc({ d, note }: { d: { id: string; title: string; type: string | null; archived?: number }; note?: ReactNode }) {
  return (
    <Link to={docUrl(d.id)} className={cn("group flex items-start gap-3 rounded-[6px] border border-line bg-surface/60 p-3 transition-colors hover:border-line-strong hover:bg-surface", !!d.archived && "opacity-60")}>
      <TypeIcon type={d.type} size="sm" />
      <span className="min-w-0">
        <span className="font-read block text-[15px] leading-snug group-hover:text-accent">{d.title}</span>
        <span className="mt-0.5 block text-[11.5px] text-subtle">{label.type(d.type)}{note ? <>, {note}</> : null}</span>
      </span>
    </Link>
  );
}

export function DocumentPage() {
  useCastle();
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const nav = useNavigate();
  const meta = useMeta();
  const toast = useToast();
  const { openNew, focus, setFocus } = useShell();
  const peek = (location.state as { peek?: DocSummary } | null)?.peek;
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<{ label: string; body: string } | null>(null);
  const [dialog, setDialog] = useState<"trash" | "archive" | "relate" | null>(null);
  const [panel, setPanel] = useState(() => localStorage.getItem(PANEL_KEY) !== "closed");
  const editing = params.get("edit") === "1";
  const { data: categories } = useApi(api.categories);
  const { data: allTags } = useApi(api.tags);

  const load = useCallback(async () => {
    try { setDoc(await api.get(id)); setError(null); } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useEffect(() => { setDoc(null); load(); api.visit(id).catch(() => {}); }, [load, id]);
  useEffect(() => { localStorage.setItem(PANEL_KEY, panel ? "open" : "closed"); }, [panel]);

  // Esc leaves distraction-free reading (the editor keeps Esc for itself only when nothing is open).
  useEffect(() => {
    if (!focus) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("[role=dialog]")) setFocus(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focus, setFocus]);

  const head = doc ?? peek;
  const room = roomOf(head?.type ?? null);
  useCrumbs(head ? [{ label: room.plain, to: room.to }, { label: head.title }] : null, [head?.title, room.key]);

  const reading = useMemo(() => (doc ? bodyForReading(doc.body, doc.title) : { text: "", offset: 0 }), [doc]);
  const toc = useMemo(() => headingsOf(reading.text), [reading.text]);
  const showToc = toc.length >= 3 || (toc.length >= 2 && (doc?.word_count ?? 0) > 500);
  const active = useActiveHeading(showToc && !editing ? toc.map((h) => h.id) : []);
  const neighbours = useShelfNeighbours(doc);

  const act = async (fn: () => Promise<Doc>, done?: string) => {
    setActionErr(null);
    try { setDoc(await fn()); dataChanged(); if (done) toast({ tone: "ok", text: done }); } catch (e) {
      setActionErr(errMsg(e));
      if (e instanceof ApiError && e.status === 409) load();
    }
  };
  const patch = (set: Record<string, unknown>, unset: string[] = []) => doc && act(() => api.patch(doc.id, set, unset));
  const setField = (k: string, v: string) => (v ? patch({ [k]: v }) : patch({}, [k]));
  const setEditing = (v: boolean) => { const p = new URLSearchParams(params); v ? p.set("edit", "1") : p.delete("edit"); setParams(p, { replace: true }); };

  if (error) return <div className="mx-auto max-w-3xl space-y-3 px-8 py-10"><ErrorBox message={error} /><Button onClick={() => nav("/library")}>Vai all'archivio</Button></div>;

  // Before the document arrives, the card that was clicked (peek) already gives the header.
  if (!doc) {
    return (
      <div className="mx-auto max-w-[42rem] px-8 pt-14">
        {peek && (
          <>
            <div className="mb-4 flex items-center gap-2 text-[12.5px] text-subtle"><TypeIcon type={peek.type} size="sm" /> {label.type(peek.type)}</div>
            <h1 className="font-display text-[clamp(2.4rem,4.4vw,3.6rem)] leading-[1.04]" style={{ viewTransitionName: VT_TITLE }}>{peek.title}</h1>
          </>
        )}
        <div className="mt-10"><Loading label="Apro il volume" /></div>
      </div>
    );
  }

  const isProject = doc.type === "project";
  const statuses = isProject ? meta.project_statuses : [...new Set([...meta.generic_statuses, ...meta.project_statuses])];
  const tasks = doc.tasks.filter((x) => !x.milestone);
  const milestones = doc.tasks.filter((x) => x.milestone);
  const due = daysUntil(doc.target_date);
  const toggle = (line: number, done: boolean) => act(() => api.toggleTask(doc.id, line, done, doc.hash));
  const fm = doc.frontmatter;
  const sidePanel = panel && !focus;

  const header = (
    <header className="mb-10">
      <p className="mb-4 border-b border-dashed border-line pb-2 font-mono text-[11px] text-subtle"><span style={{ color: `var(--room-${roomOf(doc.type).key})` }}>{shelfMark(doc)}</span><span className="ml-3">{roomOf(doc.type).name}</span></p>
      <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 text-[12.5px] text-subtle">
        <span className="inline-flex items-center gap-2"><TypeIcon type={doc.type} size="sm" />{label.type(doc.type)}</span>
        {doc.category && <span>{doc.category}</span>}
        <StatusBadge value={doc.status} /><ConfidenceBadge value={doc.confidence} />
        {doc.parse_error && <Badge tone="danger">{doc.parse_error}</Badge>}
      </div>
      <h1 className="font-display text-[clamp(2.4rem,4.4vw,3.6rem)] leading-[1.04] text-balance" style={{ viewTransitionName: VT_TITLE }}>{doc.title}</h1>
      <p className="mt-5 text-[13px] text-subtle">
        {doc.event_date && <>Data dell'evento <span className="tnum text-muted">{formatDate(doc.event_date)}</span>. </>}
        Creato il <span className="tnum text-muted">{formatDate(doc.created)}</span>
        {doc.updated && doc.updated !== doc.created && <>, modificato il <span className="tnum text-muted">{formatDate(doc.updated)}</span></>}.
        {doc.word_count > 60 && <> Circa {readingMinutes(doc.word_count)} min di lettura.</>}
      </p>
      {doc.source && <p className="mt-1 text-[13px] text-subtle">Fonte: <span className="text-muted">{doc.source}</span></p>}
      {doc.tags.length > 0 && <div className="mt-4 flex flex-wrap gap-1.5">{doc.tags.map((x) => <Link key={x} to={`/library?tag=${encodeURIComponent(x)}`}><Tag>{x}</Tag></Link>)}</div>}
    </header>
  );

  const article = (
    <article className="min-w-0">
      {actionErr && <div className="mb-4"><ErrorBox message={actionErr} /></div>}
      {!!doc.archived && (
        <div className="mb-6 flex items-center gap-2 rounded-[6px] border border-line bg-elevated/50 px-3 py-2 text-[12.5px] text-muted">
          <Archive className="size-3.5" /> Documento archiviato{fm.archived_on ? ` il ${formatDate(String(fm.archived_on))}` : ""}: resta cercabile ma non compare nelle viste attive.
        </div>
      )}
      {doc.inbox_status && doc.inbox_status !== "accepted" && (
        <div className="mb-6 rounded-[6px] border border-line bg-accent-soft px-3 py-2 text-[12.5px] text-accent">
          Questo elemento è nell'Inbox ({label.status(doc.inbox_status)}). <Link to={`/inbox?item=${encodeURIComponent(doc.id)}`} className="underline">Rivedilo e convertilo</Link>.
        </div>
      )}
      {header}
      {doc.confidence && doc.confidence !== "confirmed" && (
        <div className="mb-8 border-l-2 border-warn/60 pl-4 text-[13px] leading-relaxed text-warn">
          {t().confidenceHelp[doc.confidence]} Quando l'hai verificato, imposta la certezza su “Confermato” nella scheda.
        </div>
      )}
      <Markdown text={reading.text} docPath={doc.path} onToggleTask={toggle} lineOffset={reading.offset} />
      {!doc.body.trim() && (
        <button onClick={() => setEditing(true)} className="font-read text-[17px] italic text-subtle transition-colors hover:text-fg cursor-pointer">
          Pagina bianca. Inizia a scrivere.
        </button>
      )}

      {(doc.backlinks.length > 0 || neighbours.length > 0) && (
        <footer className="mt-20 space-y-10 border-t border-line pt-10">
          {doc.backlinks.length > 0 && (
            <section>
              <h2 className="font-display mb-1 text-[26px]">Chi cita questo documento</h2>
              <p className="mb-4 text-[13px] text-subtle">Documenti che lo collegano, nel testo o nei metadati.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {doc.backlinks.map((b) => <MiniDoc key={b.path} d={b} note={(b.rel ?? "").split(",").filter(Boolean).map((r) => label.rel(r)).join(", ") || undefined} />)}
              </div>
            </section>
          )}
          {neighbours.length > 0 && (
            <section>
              <h2 className="font-display mb-1 text-[26px]">Sullo stesso scaffale</h2>
              <p className="mb-4 text-[13px] text-subtle">Condividono almeno un tag e non sono ancora collegati.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {neighbours.map((d) => <MiniDoc key={d.path} d={d} note={d.tags.filter((x) => doc.tags.includes(x)).map((x) => `#${x}`).join(" ")} />)}
              </div>
            </section>
          )}
        </footer>
      )}
    </article>
  );

  const card = (
    <aside aria-label="Scheda del documento" className="space-y-5 text-[12.5px] lg:sticky lg:top-16 lg:max-h-[calc(100vh-5rem)] lg:self-start lg:overflow-y-auto lg:pb-6 lg:pr-1">
      {showToc && <PanelSection title="In questo documento"><Contents items={toc} active={active} /></PanelSection>}

      {isProject && (
        <PanelSection title="Progetto">
          <div className="space-y-2">
            <div className="flex items-center justify-between"><span className="text-subtle">Avanzamento</span><span className="tnum">{doc.tasks_total ? `${doc.tasks_done} di ${doc.tasks_total}, ${doc.progress}%` : "nessuna attività"}</span></div>
            <ProgressBar value={doc.progress} />
            <MetaRow k="Priorità">
              <Select className={inlineSelect} value={doc.priority ?? ""} onChange={(e) => setField("priority", e.target.value)}>
                <option value="">—</option>{meta.priorities.map((p) => <option key={p} value={p}>{label.priority(p)}</option>)}
              </Select>
            </MetaRow>
            <MetaRow k="Inizio"><Input type="date" className={cn(inlineSelect, "w-36")} value={doc.start_date ?? ""} onChange={(e) => setField("start_date", e.target.value)} /></MetaRow>
            <MetaRow k="Scadenza">
              <span className="inline-flex items-center gap-1">
                {due !== null && due <= 14 && doc.status !== "completed" && <Badge tone={due < 0 ? "danger" : "warn"}>{due < 0 ? `scaduto da ${-due} g` : due === 0 ? "oggi" : `tra ${due} g`}</Badge>}
                <Input type="date" className={cn(inlineSelect, "w-36")} value={doc.target_date ?? ""} onChange={(e) => setField("target_date", e.target.value)} />
              </span>
            </MetaRow>
            <div>
              <span className="text-subtle">Obiettivo</span>
              <Textarea key={doc.hash} rows={2} defaultValue={String(fm.objective ?? "")} placeholder="Cosa vuoi ottenere?"
                onBlur={(e) => e.target.value !== String(fm.objective ?? "") && setField("objective", e.target.value.trim())}
                className="mt-1 resize-none text-[12.5px]" />
            </div>
          </div>
          {milestones.length > 0 && (
            <div className="mt-3">
              <div className="mb-1 text-subtle">Milestone</div>
              {milestones.map((m) => (
                <label key={m.line} className="flex items-start gap-2 py-0.5 cursor-pointer">
                  <input type="checkbox" checked={m.done} onChange={(e) => toggle(m.line, e.target.checked)} className="mt-0.5 accent-[var(--accent)]" />
                  <span className={cn(m.done && "text-subtle line-through")}>{m.text}</span>
                </label>
              ))}
            </div>
          )}
          {tasks.length > 0 && (
            <div className="mt-3">
              <div className="mb-1 text-subtle">Attività aperte: {tasks.filter((x) => !x.done).length}</div>
              {tasks.filter((x) => !x.done).slice(0, 8).map((m) => (
                <label key={m.line} className="flex items-start gap-2 py-0.5 cursor-pointer">
                  <input type="checkbox" checked={false} onChange={() => toggle(m.line, true)} className="mt-0.5 accent-[var(--accent)]" />
                  <span>{m.text}</span>
                </label>
              ))}
            </div>
          )}
          {doc.tasks.length === 0 && <p className="mt-2 text-subtle">Aggiungi attività con <code>- [ ] testo</code> nella sezione “Attività” e milestone sotto “## Milestone”.</p>}
        </PanelSection>
      )}

      <DocAI doc={doc} />

      <PanelSection title="Scheda">
        <div className="space-y-0.5">
          <MetaRow k="Tipo">
            <Select className={inlineSelect} value={doc.type ?? "note"} onChange={(e) => patch({ type: e.target.value })}>
              {meta.types.map((x) => <option key={x} value={x}>{label.type(x)}</option>)}
            </Select>
          </MetaRow>
          <MetaRow k="Stato">
            <Select className={inlineSelect} value={doc.status ?? ""} onChange={(e) => setField("status", e.target.value)}>
              <option value="">—</option>{statuses.map((x) => <option key={x} value={x}>{label.status(x)}</option>)}
            </Select>
          </MetaRow>
          <MetaRow k="Certezza">
            <Select className={inlineSelect} value={doc.confidence ?? "confirmed"} onChange={(e) => patch({ confidence: e.target.value })}>
              {meta.confidences.map((x) => <option key={x} value={x}>{label.confidence(x)}</option>)}
            </Select>
          </MetaRow>
          <MetaRow k="Edificio">
            <Select className={inlineSelect} value={doc.tower_origin === "explicit" ? doc.tower ?? "" : ""} aria-label="Torre o edificio"
              title={doc.tower ? `${towerByKey(doc.tower)?.name}: ${doc.tower_origin ? ORIGIN_LABEL[doc.tower_origin] : ""}` : undefined}
              onChange={(e) => setField("tower", e.target.value)}>
              <option value="">{doc.tower && doc.tower_origin !== "explicit" ? `${towerByKey(doc.tower)?.short} (${doc.tower_origin ? ORIGIN_LABEL[doc.tower_origin] : "automatica"})` : "Automatica"}</option>
              {allBuildings().map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
            </Select>
          </MetaRow>
          <MetaRow k="Categoria">
            <Input key={`c-${doc.hash}`} list="ss-categories" defaultValue={doc.category ?? ""} placeholder="—"
              onBlur={(e) => e.target.value.trim() !== (doc.category ?? "") && setField("category", e.target.value.trim())}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              className={cn(inlineSelect, "w-40")} />
            <datalist id="ss-categories">{(categories ?? []).map((c) => <option key={c.category} value={c.category} />)}</datalist>
          </MetaRow>
          <MetaRow k="Data evento"><Input type="date" className={cn(inlineSelect, "w-36")} value={doc.event_date ?? ""} onChange={(e) => setField("event_date", e.target.value)} /></MetaRow>
          <MetaRow k="Creato"><span className="tnum">{formatDate(doc.created)}</span></MetaRow>
          <MetaRow k="Modificato"><span className="tnum">{formatDate(doc.updated)}</span></MetaRow>
          <MetaRow k="Fonte"><span className="block truncate" title={doc.source ?? ""}>{doc.source ?? "—"}</span></MetaRow>
          {doc.identity_aspect && <MetaRow k="Aspetto">{label.aspect(doc.identity_aspect)}</MetaRow>}
        </div>
        <div className="mt-3">
          <div className="mb-1 text-subtle">Tag</div>
          <TagEditor tags={doc.tags} onChange={(tags) => patch({ tags })} suggestions={(allTags ?? []).map((x) => x.tag)} />
        </div>
        {Array.isArray(fm.attachments) && fm.attachments.length > 0 && (
          <div className="mt-3">
            <div className="mb-1 text-subtle">Allegati</div>
            {(fm.attachments as string[]).map((a) => (
              <a key={a} href={`/api/assets?path=${encodeURIComponent(a)}`} target="_blank" rel="noreferrer" className="block truncate text-accent hover:underline" title={a}>{a.split("/").pop()}</a>
            ))}
          </div>
        )}
        <div className="mt-3 font-mono text-[10.5px] leading-relaxed text-subtle break-all">{doc.path}<br />id {doc.id}</div>
      </PanelSection>

      <PanelSection title={<>Collegamenti <span className="font-sans text-[12px] text-subtle">{doc.outgoing.length}</span></>} action={
        <div className="flex gap-3">
          <button onClick={() => setDialog("relate")} className="flex items-center gap-1 text-subtle hover:text-fg cursor-pointer" title="Collega a un documento esistente"><Link2 className="size-3" /> Collega</button>
          <button onClick={() => openNew({ related: doc.id })} className="flex items-center gap-1 text-subtle hover:text-fg cursor-pointer" title="Crea un nuovo documento collegato"><Plus className="size-3" /> Nuovo</button>
        </div>
      }>
        {doc.outgoing.length === 0 && <p className="text-subtle">Nessun collegamento in uscita.</p>}
        {doc.outgoing.map((l, i) => (
          <div key={i} className="group flex items-center gap-1.5 py-0.5">
            <ArrowRight className="size-3 shrink-0 text-subtle" />
            {l.doc ? <Link to={docUrl(l.doc.id)} className="flex min-w-0 items-center gap-1.5 hover:text-accent"><TypeIcon type={l.doc.type} size="sm" /><span className="truncate">{l.doc.title}</span></Link>
              : <span className="truncate text-danger" title="Documento di destinazione non trovato">{l.target}</span>}
            <span className="ml-auto shrink-0 text-[10.5px] text-subtle" title={l.origin === "body" ? "link nel testo" : "relazione nei metadati"}>{label.rel(l.rel)}</span>
            {l.origin !== "body" && (
              <button onClick={() => act(() => api.unrelate(doc.id, l.target))} className="shrink-0 rounded p-0.5 text-subtle opacity-0 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100 cursor-pointer" title="Rimuovi collegamento" aria-label="Rimuovi collegamento"><X className="size-3" /></button>
            )}
          </div>
        ))}
        {doc.backlinks.length > 0 && <p className="mt-2 text-subtle">Citato da {doc.backlinks.length} {doc.backlinks.length === 1 ? "documento" : "documenti"}, elencati in fondo alla pagina.</p>}
      </PanelSection>

      <PanelSection title={<>Storico <span className="font-sans text-[12px] text-subtle">{doc.history.length}</span></>}>
        {doc.history.length === 0 && <p className="text-subtle">Nessuna modifica registrata dall'app.</p>}
        <div className="max-h-64 overflow-y-auto">
          {doc.history.map((h, i) => {
            const content = (
              <>
                <History className="mt-0.5 size-3 shrink-0 text-subtle" />
                <span className="min-w-0">
                  <span className="tnum">{formatStamp(h.saved_at)}</span> <span className="text-subtle">{label.action(h.action)}, {h.device}</span>
                  {h.reason && <span className="block truncate text-subtle" title={h.reason}>{h.reason}</span>}
                </span>
              </>
            );
            return h.snapshot ? (
              <button key={i} onClick={async () => { const s = await api.snapshot(h.snapshot!); setSnapshot({ label: formatStamp(h.saved_at), body: s.body }); }}
                className="flex w-full items-start gap-1.5 py-1 text-left hover:text-accent cursor-pointer" title="Vedi la versione precedente">{content}</button>
            ) : <div key={i} className="flex items-start gap-1.5 py-1">{content}</div>;
          })}
        </div>
      </PanelSection>
    </aside>
  );

  const toolbar = (
    <div className={cn("flex flex-wrap items-center gap-1.5", focus ? "fixed right-6 top-4 z-30 rounded-[8px] border border-line bg-surface/90 p-1 backdrop-blur" : "mb-2")}>
      {!focus && <button onClick={() => nav(-1)} className="mr-auto flex items-center gap-1 text-[12.5px] text-subtle transition-colors hover:text-fg cursor-pointer"><ArrowLeft className="size-3.5" /> Indietro</button>}
      {!editing && <>
        <Button size="sm" variant="ghost" onClick={() => act(() => api.favorite(doc.id, !doc.favorite), doc.favorite ? "Tolto dai preferiti" : "Aggiunto ai preferiti")}
          title={doc.favorite ? "Rimuovi dai preferiti" : "Aggiungi ai preferiti"} aria-pressed={!!doc.favorite}>
          <Star className={cn("size-3.5", doc.favorite && "fill-accent text-accent")} /> {!focus && (doc.favorite ? "Preferito" : "Preferiti")}
        </Button>
        <Button size="sm" onClick={() => setEditing(true)}><Pencil className="size-3" /> {t().common.edit}</Button>
      </>}
      <Button size="sm" variant="ghost" onClick={() => setFocus(!focus)} title={focus ? "Esci dalla lettura senza distrazioni (Esc)" : "Lettura senza distrazioni"}>
        {focus ? <><Minimize2 className="size-3.5" /> Esci <Kbd>Esc</Kbd></> : <><Maximize2 className="size-3.5" /> Concentrazione</>}
      </Button>
      {!focus && !editing && <>
        <Button size="sm" variant="ghost" onClick={() => setPanel(!panel)} title={panel ? "Nascondi la scheda" : "Mostra la scheda"} aria-pressed={panel} className="hidden lg:inline-flex">
          {panel ? <PanelRightClose className="size-3.5" /> : <PanelRightOpen className="size-3.5" />} Scheda
        </Button>
        <span className="mx-1 h-4 w-px bg-line" aria-hidden />
        <Button size="sm" variant="ghost" title="Crea una copia di questo documento" onClick={async () => {
          try { const d = await api.duplicate(doc.id); dataChanged(); toast({ tone: "ok", text: "Copia creata" }); nav(docUrl(d.id)); } catch (e) { setActionErr(errMsg(e)); }
        }}><Copy className="size-3" /> Duplica</Button>
        {doc.archived
          ? <Button size="sm" variant="ghost" onClick={() => act(() => api.archive(doc.id, false), "Ripristinato")}><ArchiveRestore className="size-3" /> Ripristina</Button>
          : <Button size="sm" variant="ghost" onClick={() => setDialog("archive")}><Archive className="size-3" /> Archivia</Button>}
        <Button size="sm" variant="danger" onClick={() => setDialog("trash")} title="Sposta nel cestino" aria-label="Sposta nel cestino"><Trash2 className="size-3" /></Button>
      </>}
    </div>
  );

  return (
    <div className={cn("mx-auto px-8 pb-16", focus ? "max-w-[1100px] pt-16" : "max-w-[1240px] pt-6")}>
      {toolbar}
      <AnimatePresence mode="wait" initial={false}>
        {editing ? (
          <motion.div key="edit" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
            <Editor doc={doc} focus={focus} onDone={(d) => {
              if (d) { setDoc(d); toast({ tone: "ok", text: "Salvato" }); } else load();
              setEditing(false);
            }} />
          </motion.div>
        ) : (
          <motion.div key="read" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className={cn("mt-8 grid gap-14", sidePanel ? "lg:grid-cols-[minmax(0,1fr)_288px]" : "grid-cols-1")}>
            <div className={cn("min-w-0", !sidePanel && "relative")}>
              <div className="parchment mx-auto max-w-[46rem] rounded-[4px] border border-line px-6 py-10 shadow-sm sm:px-12">{article}</div>
              {focus && showToc && (
                <div className="fixed left-8 top-24 hidden w-52 2xl:block"><Contents items={toc} active={active} /></div>
              )}
            </div>
            {sidePanel && card}
          </motion.div>
        )}
      </AnimatePresence>

      {!sidePanel && !focus && !editing && (
        <p className="mx-auto mt-12 flex max-w-[42rem] items-center gap-2 text-[12.5px] text-subtle">
          <BookOpen className="size-3.5" /> La scheda è nascosta.
          <button onClick={() => setPanel(true)} className="text-accent underline-offset-4 hover:underline cursor-pointer">Mostra metadati, collegamenti e storico</button>
        </p>
      )}

      <Modal open={!!snapshot} onClose={() => setSnapshot(null)} title={`Versione salvata prima della modifica del ${snapshot?.label ?? ""}`} width={780}>
        <div className="p-6"><Markdown text={snapshot?.body ?? ""} /></div>
      </Modal>
      <Modal open={dialog === "relate"} onClose={() => setDialog(null)} title="Collega a un documento" width={560}>
        <RelationPicker doc={doc} onDone={(d) => { setDoc(d); setDialog(null); toast({ tone: "ok", text: "Collegamento aggiunto" }); }} />
      </Modal>
      <ConfirmDialog open={dialog === "archive"} onClose={() => setDialog(null)} title="Archiviare il documento?"
        message={<>“{doc.title}” non comparirà più nelle viste attive ma resta nella vault, cercabile e ripristinabile in qualsiasi momento dalla vista “Archiviati”.</>}
        confirmLabel="Archivia" onConfirm={() => act(() => api.archive(doc.id, true), "Archiviato")} />
      <ConfirmDialog open={dialog === "trash"} onClose={() => setDialog(null)} title="Spostare nel cestino?" danger
        message={<>“{doc.title}” verrà spostato in <code>00_SYSTEM/_trash/</code> dentro la vault (non viene cancellato dal disco) e una copia resta nello storico. Se vuoi solo toglierlo dalle viste, usa <b>Archivia</b>.</>}
        confirmLabel="Sposta nel cestino"
        onConfirm={async () => { await api.trash(doc.id); dataChanged(); toast({ tone: "ok", text: "Spostato nel cestino" }); nav("/library"); }} />
    </div>
  );
}
