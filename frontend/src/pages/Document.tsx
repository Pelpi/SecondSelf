import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Archive, ArchiveRestore, ArrowLeft, ArrowRight, Columns2, Copy, Eye, History, Link2, Pencil, Plus, Star, Trash2, X,
} from "lucide-react";
import { api, ApiError, docUrl, type Doc } from "../lib/api";
import { label, t } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { useShell } from "../lib/shell";
import { TypeIcon } from "../lib/types";
import { dataChanged, useApi } from "../lib/useApi";
import { cn, daysUntil, formatDate, formatStamp } from "../lib/utils";
import { Markdown } from "../components/Markdown";
import {
  Badge, Button, ConfidenceBadge, ConfirmDialog, ErrorBox, Input, Kbd, Loading, Modal, ProgressBar,
  Segmented, Select, StatusBadge, TagEditor, Textarea,
} from "../components/ui";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// -- editor --------------------------------------------------------------------------

function Editor({ doc, onDone }: { doc: Doc; onDone: (d?: Doc) => void }) {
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

  const textarea = (
    <Textarea id="doc-body" value={body} onChange={(e) => setBody(e.target.value)} spellCheck
      aria-label="Contenuto Markdown"
      onKeyDown={(e) => {
        if (e.key === "Tab") { e.preventDefault(); insert("  "); }
      }}
      className="min-h-[62vh] flex-1 resize-none font-mono text-[13.5px] leading-[1.75] border-0 focus:ring-0 px-0 bg-transparent" />
  );

  return (
    <div className="animate-in">
      <div className="sticky top-0 z-20 -mx-8 mb-4 flex flex-wrap items-center gap-2 border-b border-line bg-bg/90 px-8 py-2 backdrop-blur">
        <Segmented value={mode} onChange={setMode} options={[
          { value: "write", label: <><Pencil className="size-3" /> Scrivi</> },
          { value: "split", label: <><Columns2 className="size-3" /> Affiancato</> },
          { value: "preview", label: <><Eye className="size-3" /> Anteprima</> },
        ]} />
        <div className="hidden items-center gap-0.5 md:flex">
          {[["## ", "", "Titolo"], ["**", "**", "Grassetto"], ["- [ ] ", "", "Attività"], ["| Colonna | Colonna |\n| --- | --- |\n| ", " |  |", "Tabella"], ["```\n", "\n```", "Codice"], ["[[", "]]", "Collegamento interno"]].map(([b, a, l]) => (
            <button key={l} type="button" onClick={() => insert(b, a)} className="rounded px-2 h-7 text-[12px] text-muted hover:text-fg hover:bg-elevated cursor-pointer">{l}</button>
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
        className="mb-3 w-full bg-transparent text-[26px] font-semibold tracking-tight outline-none placeholder:text-subtle" placeholder="Titolo" />
      <div className={cn("flex gap-8", mode === "split" ? "flex-row" : "flex-col")}>
        {mode !== "preview" && <div className={cn("flex flex-col", mode === "split" ? "w-1/2" : "mx-auto w-full max-w-[78ch]")}>{textarea}</div>}
        {mode !== "write" && (
          <div className={cn(mode === "split" ? "w-1/2 border-l border-line pl-8" : "mx-auto w-full max-w-[78ch]", "min-h-[62vh]")}>
            <Markdown text={body} docPath={doc.path} />
          </div>
        )}
      </div>
      <div className="mx-auto mt-6 max-w-[78ch]">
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
    <section className="border-b border-line pb-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[11px] font-medium uppercase tracking-wider text-subtle">{title}</h3>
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
      <p className="text-[12px] text-subtle">“{doc.title}” <b className="text-muted">{label.rel(rel)}</b> → documento scelto</p>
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

// -- page -------------------------------------------------------------------------------

export function DocumentPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const meta = useMeta();
  const { openNew } = useShell();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<{ label: string; body: string } | null>(null);
  const [dialog, setDialog] = useState<"trash" | "archive" | "relate" | null>(null);
  const editing = params.get("edit") === "1";
  const { data: categories } = useApi(api.categories);
  const { data: allTags } = useApi(api.tags);

  const load = useCallback(async () => {
    try { setDoc(await api.get(id)); setError(null); } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useEffect(() => { setDoc(null); load(); api.visit(id).catch(() => {}); }, [load, id]);

  const act = async (fn: () => Promise<Doc>) => {
    setActionErr(null);
    try { setDoc(await fn()); dataChanged(); } catch (e) {
      setActionErr(errMsg(e));
      if (e instanceof ApiError && e.status === 409) load();
    }
  };
  const patch = (set: Record<string, unknown>, unset: string[] = []) => doc && act(() => api.patch(doc.id, set, unset));
  const setField = (k: string, v: string) => (v ? patch({ [k]: v }) : patch({}, [k]));

  if (error) return <div className="mx-auto max-w-3xl px-8 py-10 space-y-3"><ErrorBox message={error} /><Button onClick={() => nav("/library")}>Vai alla libreria</Button></div>;
  if (!doc) return <Loading />;

  const setEditing = (v: boolean) => { const p = new URLSearchParams(params); v ? p.set("edit", "1") : p.delete("edit"); setParams(p, { replace: true }); };
  if (editing) {
    return <div className="mx-auto max-w-[1400px] px-8 pb-10"><Editor doc={doc} onDone={(d) => { if (d) setDoc(d); else load(); setEditing(false); }} /></div>;
  }

  const isProject = doc.type === "project";
  const statuses = isProject ? meta.project_statuses : [...new Set([...meta.generic_statuses, ...meta.project_statuses])];
  const hasH1 = doc.body.trimStart().startsWith("# ");
  const text = hasH1 ? doc.body : `# ${doc.title}\n\n${doc.body}`;
  const tasks = doc.tasks.filter((x) => !x.milestone);
  const milestones = doc.tasks.filter((x) => x.milestone);
  const due = daysUntil(doc.target_date);
  const toggle = (line: number, done: boolean) => act(() => api.toggleTask(doc.id, line, done, doc.hash));
  const fm = doc.frontmatter;

  return (
    <div className="mx-auto max-w-[1280px] px-8 py-6 animate-in">
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <button onClick={() => nav(-1)} className="mr-auto flex items-center gap-1 text-[12px] text-subtle hover:text-fg cursor-pointer"><ArrowLeft className="size-3.5" /> Indietro</button>
        <Button size="sm" variant="ghost" onClick={() => act(() => api.favorite(doc.id, !doc.favorite))} title={doc.favorite ? "Rimuovi dai preferiti" : "Aggiungi ai preferiti"}>
          <Star className={cn("size-3.5", doc.favorite && "fill-warn text-warn")} /> {doc.favorite ? "Preferito" : "Preferiti"}
        </Button>
        <Button size="sm" onClick={() => setEditing(true)}><Pencil className="size-3" /> {t().common.edit}</Button>
        <Button size="sm" variant="ghost" title="Duplica" onClick={async () => {
          try { const d = await api.duplicate(doc.id); dataChanged(); nav(docUrl(d.id)); } catch (e) { setActionErr(errMsg(e)); }
        }}><Copy className="size-3" /> Duplica</Button>
        {doc.archived
          ? <Button size="sm" variant="ghost" onClick={() => act(() => api.archive(doc.id, false))}><ArchiveRestore className="size-3" /> Ripristina</Button>
          : <Button size="sm" variant="ghost" onClick={() => setDialog("archive")}><Archive className="size-3" /> Archivia</Button>}
        <Button size="sm" variant="danger" onClick={() => setDialog("trash")} title="Sposta nel cestino"><Trash2 className="size-3" /></Button>
      </div>

      {actionErr && <div className="mb-4"><ErrorBox message={actionErr} /></div>}
      {!!doc.archived && (
        <div className="mb-4 flex items-center gap-2 rounded-md border border-line bg-elevated/50 px-3 py-2 text-[12px] text-muted">
          <Archive className="size-3.5" /> Documento archiviato{fm.archived_on ? ` il ${formatDate(String(fm.archived_on))}` : ""}: resta cercabile ma non compare nelle viste attive.
        </div>
      )}
      {doc.inbox_status && doc.inbox_status !== "accepted" && (
        <div className="mb-4 flex items-center gap-2 rounded-md border border-line bg-accent-soft px-3 py-2 text-[12px] text-accent">
          Questo elemento è nell'Inbox ({label.status(doc.inbox_status)}). <Link to={`/inbox?item=${encodeURIComponent(doc.id)}`} className="underline">Rivedilo e convertilo</Link>.
        </div>
      )}

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_300px]">
        <article className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[12px] text-subtle">
            <TypeIcon type={doc.type} size="sm" /><span>{label.type(doc.type)}</span>
            {doc.category && <span>· {doc.category}</span>}
            <StatusBadge value={doc.status} /><ConfidenceBadge value={doc.confidence} />
            {doc.parse_error && <Badge tone="danger">{doc.parse_error}</Badge>}
          </div>
          {doc.confidence && doc.confidence !== "confirmed" && (
            <div className="my-3 rounded-md border border-warn/25 bg-warn/5 px-3 py-2 text-[12px] text-warn">
              {t().confidenceHelp[doc.confidence]} Quando l'hai verificato, imposta la certezza su “Confermato” nel pannello a destra.
            </div>
          )}
          <div className="mt-4"><Markdown text={text} docPath={doc.path} onToggleTask={toggle} lineOffset={hasH1 ? 0 : 2} /></div>
          {!doc.body.trim() && <button onClick={() => setEditing(true)} className="mt-2 text-[13px] text-subtle hover:text-fg cursor-pointer">Documento vuoto — inizia a scrivere…</button>}
        </article>

        <aside className="space-y-4 text-[12px] lg:sticky lg:top-6 lg:self-start lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto lg:pr-1">
          {isProject && (
            <PanelSection title="Progetto">
              <div className="space-y-2">
                <div className="flex items-center justify-between"><span className="text-subtle">Avanzamento</span><span className="tabular-nums">{doc.tasks_total ? `${doc.tasks_done}/${doc.tasks_total} · ${doc.progress}%` : "nessuna attività"}</span></div>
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
                    className="mt-1 resize-none text-[12px]" />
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
                  <div className="mb-1 text-subtle">Attività aperte · {tasks.filter((x) => !x.done).length}</div>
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

          <PanelSection title="Metadati">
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
              <MetaRow k="Categoria">
                <Input key={`c-${doc.hash}`} list="ss-categories" defaultValue={doc.category ?? ""} placeholder="—"
                  onBlur={(e) => e.target.value.trim() !== (doc.category ?? "") && setField("category", e.target.value.trim())}
                  onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                  className={cn(inlineSelect, "w-40")} />
                <datalist id="ss-categories">{(categories ?? []).map((c) => <option key={c.category} value={c.category} />)}</datalist>
              </MetaRow>
              <MetaRow k="Data evento"><Input type="date" className={cn(inlineSelect, "w-36")} value={doc.event_date ?? ""} onChange={(e) => setField("event_date", e.target.value)} /></MetaRow>
              <MetaRow k="Creato">{formatDate(doc.created)}</MetaRow>
              <MetaRow k="Modificato">{formatDate(doc.updated)}</MetaRow>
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
            <div className="mt-3 font-mono text-[10px] leading-relaxed text-subtle break-all">{doc.path}<br />id: {doc.id}</div>
          </PanelSection>

          <PanelSection title={`Collegamenti · ${doc.outgoing.length}`} action={
            <div className="flex gap-1">
              <button onClick={() => setDialog("relate")} className="flex items-center gap-1 text-subtle hover:text-fg cursor-pointer" title="Collega a un documento esistente"><Link2 className="size-3" /> Collega</button>
              <button onClick={() => openNew({ related: doc.id })} className="ml-2 flex items-center gap-1 text-subtle hover:text-fg cursor-pointer" title="Crea un nuovo documento collegato"><Plus className="size-3" /> Nuovo</button>
            </div>
          }>
            {doc.outgoing.length === 0 && <p className="text-subtle">Nessun collegamento in uscita.</p>}
            {doc.outgoing.map((l, i) => (
              <div key={i} className="group flex items-center gap-1.5 py-0.5">
                <ArrowRight className="size-3 shrink-0 text-subtle" />
                {l.doc ? <Link to={docUrl(l.doc.id)} className="flex min-w-0 items-center gap-1.5 hover:text-accent"><TypeIcon type={l.doc.type} size="sm" /><span className="truncate">{l.doc.title}</span></Link>
                  : <span className="truncate text-danger" title="Documento di destinazione non trovato">{l.target}</span>}
                <span className="ml-auto shrink-0 text-[10px] text-subtle" title={l.origin === "body" ? "link nel testo" : "relazione nei metadati"}>{label.rel(l.rel)}</span>
                {l.origin !== "body" && (
                  <button onClick={() => act(() => api.unrelate(doc.id, l.target))} className="shrink-0 rounded p-0.5 text-subtle opacity-0 hover:text-danger group-hover:opacity-100 cursor-pointer" title="Rimuovi collegamento" aria-label="Rimuovi collegamento"><X className="size-3" /></button>
                )}
              </div>
            ))}
          </PanelSection>

          <PanelSection title={`Collegato da · ${doc.backlinks.length}`}>
            {doc.backlinks.length === 0 && <p className="text-subtle">Nessun documento punta qui.</p>}
            {doc.backlinks.map((b) => (
              <div key={b.path} className="flex items-center gap-1.5 py-0.5">
                <ArrowLeft className="size-3 shrink-0 text-subtle" />
                <Link to={docUrl(b.id)} className={cn("flex min-w-0 items-center gap-1.5 hover:text-accent", !!b.archived && "opacity-60")}><TypeIcon type={b.type} size="sm" /><span className="truncate">{b.title}</span></Link>
                <span className="ml-auto shrink-0 text-[10px] text-subtle">{(b.rel ?? "").split(",").map((r) => label.rel(r)).join(", ")}</span>
              </div>
            ))}
          </PanelSection>

          <PanelSection title={`Storico · ${doc.history.length}`}>
            {doc.history.length === 0 && <p className="text-subtle">Nessuna modifica registrata dall'app.</p>}
            <div className="max-h-64 overflow-y-auto">
              {doc.history.map((h, i) => {
                const content = (
                  <>
                    <History className="mt-0.5 size-3 shrink-0 text-subtle" />
                    <span className="min-w-0">
                      <span className="tabular-nums">{formatStamp(h.saved_at)}</span> <span className="text-subtle">· {label.action(h.action)} · {h.device}</span>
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
      </div>

      <Modal open={!!snapshot} onClose={() => setSnapshot(null)} title={`Versione salvata prima della modifica del ${snapshot?.label ?? ""}`} width={780}>
        <div className="p-6"><Markdown text={snapshot?.body ?? ""} /></div>
      </Modal>
      <Modal open={dialog === "relate"} onClose={() => setDialog(null)} title="Collega a un documento" width={560}>
        <RelationPicker doc={doc} onDone={(d) => { setDoc(d); setDialog(null); }} />
      </Modal>
      <ConfirmDialog open={dialog === "archive"} onClose={() => setDialog(null)} title="Archiviare il documento?"
        message={<>“{doc.title}” non comparirà più nelle viste attive ma resta nella vault, cercabile e ripristinabile in qualsiasi momento dalla vista “Archiviati”.</>}
        confirmLabel="Archivia" onConfirm={() => act(() => api.archive(doc.id, true))} />
      <ConfirmDialog open={dialog === "trash"} onClose={() => setDialog(null)} title="Spostare nel cestino?" danger
        message={<>“{doc.title}” verrà spostato in <code>00_SYSTEM/_trash/</code> dentro la vault (non viene cancellato dal disco) e una copia resta nello storico. Se vuoi solo toglierlo dalle viste, usa <b>Archivia</b>.</>}
        confirmLabel="Sposta nel cestino"
        onConfirm={async () => { await api.trash(doc.id); dataChanged(); nav("/library"); }} />
    </div>
  );
}
