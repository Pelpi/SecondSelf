import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, History, Pencil, Trash2, X } from "lucide-react";
import { api, ApiError, type Doc } from "../lib/api";
import { label, t } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { dataChanged } from "../lib/useApi";
import { formatDate } from "../lib/utils";
import { Markdown } from "../components/Markdown";
import { Badge, Button, ConfidenceBadge, ErrorBox, Input, Select, Spinner, StatusBadge, Textarea } from "../components/ui";

type Related = string | { id: string; rel?: string };
const relId = (r: Related) => (typeof r === "string" ? r : r.id);
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v]);

function Field({ label: l, children }: { label: string; children: React.ReactNode }) {
  return <label className="block space-y-1"><span className="text-[11px] uppercase tracking-wider text-subtle">{l}</span>{children}</label>;
}

function Editor({ doc, onDone }: { doc: Doc; onDone: (d?: Doc) => void }) {
  const meta = useMeta();
  const fm = doc.frontmatter;
  const [f, setF] = useState({
    title: String(fm.title ?? doc.title), type: String(fm.type ?? "note"), status: String(fm.status ?? ""),
    confidence: String(fm.confidence ?? "confirmed"), category: String(fm.category ?? ""),
    event_date: String(fm.event_date ?? ""), identity_aspect: String(fm.identity_aspect ?? ""),
    source: String(fm.source ?? ""),
    tags: asList(fm.tags).map(String).join(", "),
    related: (asList(fm.related) as Related[]).map(relId).join(", "),
  });
  const [body, setBody] = useState(doc.body);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<{ msg: string; copy?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const statuses = f.type === "project" ? meta.project_statuses : [...meta.generic_statuses, ...meta.project_statuses];

  const save = async () => {
    setBusy(true); setErr(null);
    const prevRelated = asList(fm.related) as Related[];
    const related = f.related.split(",").map((s) => s.trim()).filter(Boolean)
      .map((id) => prevRelated.find((r) => relId(r) === id) ?? id);
    const frontmatter: Record<string, unknown> = {
      ...fm, title: f.title.trim() || doc.title, type: f.type, status: f.status || null,
      confidence: f.confidence, category: f.category || null, event_date: f.event_date || null,
      identity_aspect: f.identity_aspect || null, source: f.source || null,
      tags: f.tags.split(",").map((s) => s.trim()).filter(Boolean), related,
    };
    try {
      const updated = await api.update(doc.id, { base_hash: doc.hash, frontmatter, body, change_reason: reason || undefined });
      dataChanged();
      onDone(updated);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setErr({ msg: e.message, copy: e.body?.saved_copy });
      else setErr({ msg: e instanceof Error ? e.message : String(e) });
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <Input value={f.title} onChange={set("title")} className="h-10 text-lg font-semibold" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="Tipo"><Select className="w-full" value={f.type} onChange={set("type")}>{meta.types.map((x) => <option key={x} value={x}>{label.type(x)}</option>)}</Select></Field>
        <Field label="Stato"><Select className="w-full" value={f.status} onChange={set("status")}><option value="">—</option>{[...new Set(statuses)].map((x) => <option key={x} value={x}>{label.status(x)}</option>)}</Select></Field>
        <Field label="Certezza"><Select className="w-full" value={f.confidence} onChange={set("confidence")}>{meta.confidences.map((x) => <option key={x} value={x}>{label.confidence(x)}</option>)}</Select></Field>
        <Field label="Data evento"><Input type="date" value={f.event_date} onChange={set("event_date")} /></Field>
        <Field label="Categoria"><Input value={f.category} onChange={set("category")} /></Field>
        <Field label="Fonte"><Input value={f.source} onChange={set("source")} /></Field>
        <Field label="Aspetto identitario"><Select className="w-full" value={f.identity_aspect} onChange={set("identity_aspect")}><option value="">—</option>{meta.identity_aspects.map((x) => <option key={x} value={x}>{label.aspect(x)}</option>)}</Select></Field>
        <Field label="Tag (separati da virgola)"><Input value={f.tags} onChange={set("tags")} /></Field>
      </div>
      <Field label="Documenti correlati (id separati da virgola)"><Input value={f.related} onChange={set("related")} className="font-mono text-[12px]" /></Field>
      <Field label="Contenuto (Markdown · link interni: [[id-documento]])">
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={22} className="font-mono text-[13px] leading-relaxed" />
      </Field>
      <Field label="Motivo della modifica (facoltativo, finisce nello storico)"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="es. confermato stato del progetto" /></Field>
      {err && <div className="space-y-2"><ErrorBox message={err.msg} />{err.copy && <p className="text-[12px] text-muted">La tua versione è in <code className="font-mono">{err.copy}</code>. Ricarica il documento per vedere la versione attuale, poi riporta le tue modifiche.</p>}</div>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => onDone()}>{t().common.cancel}</Button>
        <Button variant="primary" onClick={save} disabled={busy}>{busy ? "Salvataggio…" : t().common.save}</Button>
      </div>
    </div>
  );
}

export function DocumentPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<{ label: string; body: string } | null>(null);
  const editing = params.get("edit") === "1";

  const load = useCallback(async () => {
    try { setDoc(await api.get(id)); setError(null); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, [id]);
  useEffect(() => { setDoc(null); load(); }, [load]);

  if (error) return <div className="mx-auto max-w-3xl px-8 py-10"><ErrorBox message={error} /></div>;
  if (!doc) return <div className="py-16 flex justify-center"><Spinner /></div>;

  const setEditing = (v: boolean) => { const p = new URLSearchParams(params); v ? p.set("edit", "1") : p.delete("edit"); setParams(p, { replace: true }); };
  const trash = async () => {
    if (!confirm(`Spostare “${doc.title}” nel cestino della vault (00_SYSTEM/_trash)? Una copia resta anche nello storico.`)) return;
    await api.trash(doc.id); dataChanged(); nav(-1);
  };
  const openSnapshot = async (path: string, lbl: string) => {
    const s = await api.snapshot(path); setSnapshot({ label: lbl, body: s.body });
  };

  return (
    <div className="mx-auto max-w-6xl px-8 py-6 animate-in">
      <div className="mb-5 flex items-center justify-between">
        <button onClick={() => nav(-1)} className="flex items-center gap-1 text-[12px] text-subtle hover:text-fg cursor-pointer"><ArrowLeft className="size-3.5" /> Indietro</button>
        {!editing && (
          <div className="flex gap-2">
            <Button size="sm" onClick={() => setEditing(true)}><Pencil className="size-3" /> {t().common.edit}</Button>
            <Button size="sm" variant="danger" onClick={trash}><Trash2 className="size-3" /></Button>
          </div>
        )}
      </div>

      {editing ? <Editor doc={doc} onDone={(d) => { if (d) setDoc(d); else load(); setEditing(false); }} /> : (
        <div className="grid gap-8 lg:grid-cols-[1fr_280px]">
          <article>
            <div className="mb-1 flex flex-wrap items-center gap-2 text-[12px] text-subtle">
              <span>{label.type(doc.type)}</span><StatusBadge value={doc.status} /><ConfidenceBadge value={doc.confidence} />
              {doc.parse_error && <Badge tone="danger">{doc.parse_error}</Badge>}
            </div>
            {doc.confidence && doc.confidence !== "confirmed" && (
              <div className="my-3 rounded-md border border-warn/25 bg-warn/5 px-3 py-2 text-[12px] text-warn">
                {t().confidenceHelp[doc.confidence]} Per confermarlo, modifica il documento e imposta la certezza su “Confermato”.
              </div>
            )}
            <div className="mt-4"><Markdown text={doc.body.trim().startsWith("# ") ? doc.body : `# ${doc.title}\n\n${doc.body}`} /></div>
          </article>

          <aside className="space-y-5 text-[12px]">
            <section>
              <h3 className="mb-2 text-[11px] uppercase tracking-wider text-subtle">Metadati</h3>
              <dl className="space-y-1.5">
                {[
                  ["Registrato", formatDate(doc.created)], ["Modificato", formatDate(doc.updated)],
                  ["Data evento", formatDate(doc.event_date)], ["Fonte", doc.source ?? "—"],
                  ["Categoria", doc.category ?? "—"], ["Aspetto", doc.identity_aspect ? label.aspect(doc.identity_aspect) : "—"],
                ].map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-subtle">{k}</dt><dd className="text-right">{v}</dd></div>)}
              </dl>
              {doc.tags.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{doc.tags.map((x) => <Link key={x} to={`/knowledge?tag=${encodeURIComponent(x.toLowerCase())}`} className="rounded border border-line px-1.5 text-[11px] text-muted hover:text-fg">#{x}</Link>)}</div>}
              <div className="mt-2 font-mono text-[10px] text-subtle break-all">{doc.path}</div>
              <div className="font-mono text-[10px] text-subtle break-all">id: {doc.id}</div>
            </section>

            <section>
              <h3 className="mb-2 text-[11px] uppercase tracking-wider text-subtle">Collegamenti · {doc.outgoing.length}</h3>
              {doc.outgoing.length === 0 && <p className="text-subtle">Nessuno.</p>}
              {doc.outgoing.map((l, i) => (
                <div key={i} className="flex items-center gap-1.5 py-0.5">
                  <ArrowRight className="size-3 shrink-0 text-subtle" />
                  {l.doc ? <Link to={`/doc/${encodeURIComponent(l.doc.id)}`} className="truncate hover:text-accent">{l.doc.title}</Link>
                    : <span className="truncate text-danger" title="Destinazione non trovata">{l.target}</span>}
                  <span className="ml-auto shrink-0 text-[10px] text-subtle">{t().rel[l.rel] ?? l.rel}</span>
                </div>
              ))}
            </section>

            <section>
              <h3 className="mb-2 text-[11px] uppercase tracking-wider text-subtle">Citato da · {doc.backlinks.length}</h3>
              {doc.backlinks.length === 0 && <p className="text-subtle">Nessuno.</p>}
              {doc.backlinks.map((b) => (
                <div key={b.path} className="flex items-center gap-1.5 py-0.5">
                  <ArrowLeft className="size-3 shrink-0 text-subtle" />
                  <Link to={`/doc/${encodeURIComponent(b.id)}`} className="truncate hover:text-accent">{b.title}</Link>
                </div>
              ))}
            </section>

            <section>
              <h3 className="mb-2 text-[11px] uppercase tracking-wider text-subtle">Storico · {doc.history.length}</h3>
              {doc.history.length === 0 && <p className="text-subtle">Nessuna modifica dall'app.</p>}
              {doc.history.map((h) => {
                const when = `${h.saved_at.slice(6, 8)}/${h.saved_at.slice(4, 6)}/${h.saved_at.slice(0, 4)} ${h.saved_at.slice(9, 11)}:${h.saved_at.slice(11, 13)}`;
                return (
                  <button key={h.snapshot} onClick={() => openSnapshot(h.snapshot, when)} className="flex w-full items-start gap-1.5 py-1 text-left hover:text-accent cursor-pointer">
                    <History className="mt-0.5 size-3 shrink-0 text-subtle" />
                    <span><span className="tabular-nums">{when}</span> <span className="text-subtle">· {h.device}</span>{h.reason && <span className="block text-subtle">{h.reason}</span>}</span>
                  </button>
                );
              })}
            </section>
          </aside>
        </div>
      )}

      {snapshot && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-[8vh] backdrop-blur-[2px]" onMouseDown={() => setSnapshot(null)}>
          <div className="animate-in max-h-[80vh] w-[760px] max-w-[92vw] overflow-y-auto rounded-xl border border-line-strong bg-surface p-6 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <span className="text-[12px] text-subtle">Versione precedente · salvata prima della modifica del {snapshot.label}</span>
              <button onClick={() => setSnapshot(null)} className="text-subtle hover:text-fg cursor-pointer"><X className="size-4" /></button>
            </div>
            <Markdown text={snapshot.body} />
          </div>
        </div>
      )}
    </div>
  );
}
