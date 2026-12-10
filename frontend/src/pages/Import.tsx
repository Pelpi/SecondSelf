import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, FileUp, Paperclip, Trash2, Upload } from "lucide-react";
import { api, docUrl, type Confidence, type ImportPreview, type ImportResult } from "../lib/api";
import { label } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { TypeIcon } from "../lib/types";
import { dataChanged, useApi } from "../lib/useApi";
import { cn } from "../lib/utils";
import { Badge, Button, Card, ErrorBox, Field, Input, PageHeader, Segmented, Select, Spinner, TagEditor } from "../components/ui";
import { ConversationImport } from "../components/ConversationImport";

const ACCEPT = ".md,.markdown,.txt,.pdf,.docx,.json,.csv";
interface Row {
  p: ImportPreview; include: boolean; title: string; type: string; section: string; category: string; tags: string[];
  confidence: Confidence; keep: boolean; allowDup: boolean; result?: ImportResult;
}

const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export function ImportPage() {
  const [kind, setKind] = useState<"files" | "conversations">(() => (new URLSearchParams(location.search).get("kind") === "conversations" ? "conversations" : "files"));
  return (
    <div className="mx-auto max-w-[1200px] px-8 py-8">
      <PageHeader kicker="Importa" title="L'accettazione"
        subtitle={kind === "files" ? "Markdown, testo, PDF, Word (.docx), JSON e CSV. Tutto avviene in locale: estrazione, anteprima, metadati e salvataggio come Markdown. Nessuna AI, nessun invio esterno."
          : "Conversazioni esportate da ChatGPT, Claude o Gemini. Analizzate in locale, con anteprima e controllo dei duplicati."}
        actions={<Segmented value={kind} onChange={setKind} options={[{ value: "files", label: "Documenti" }, { value: "conversations", label: "Conversazioni AI" }]} />} />
      {kind === "files" ? <FileImport /> : <ConversationImport />}
    </div>
  );
}

function FileImport() {
  const meta = useMeta();
  const [rows, setRows] = useState<Row[]>([]);
  const [failed, setFailed] = useState<{ filename: string; error: string }[]>([]);
  const [busy, setBusy] = useState<"preview" | "commit" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [defaults, setDefaults] = useState({ section: "03_KNOWLEDGE", category: "", tags: [] as string[] });
  const [open, setOpen] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { data: categories } = useApi(api.categories);

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    setBusy("preview"); setErr(null);
    try {
      const res = await api.importPreview(files);
      setFailed((f) => [...f, ...res.filter((r) => !r.ok).map((r) => ({ filename: r.filename, error: r.error ?? "errore" }))]);
      setRows((prev) => [...prev, ...res.filter((r) => r.ok).map((p) => ({
        p, include: !p.duplicate_of, title: p.title, type: p.suggested_type, section: defaults.section || p.suggested_section,
        category: defaults.category, tags: [...defaults.tags], confidence: "extracted" as Confidence,
        keep: p.keep_attachment_default, allowDup: false,
      }))]);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); }
  };
  const update = (token: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.p.token === token ? { ...r, ...patch } : r)));
  const remove = async (token: string) => { setRows((rs) => rs.filter((r) => r.p.token !== token)); api.importDiscard(token).catch(() => {}); };
  const pending = rows.filter((r) => !r.result || r.result.status !== "imported");
  const selected = pending.filter((r) => r.include);

  const commit = async () => {
    setBusy("commit"); setErr(null);
    try {
      const res = await api.importCommit(selected.map((r) => ({
        token: r.p.token, title: r.title.trim() || r.p.filename, type: r.type, section: r.section,
        category: r.category.trim() || null, tags: r.tags, confidence: r.confidence, keep_attachment: r.keep, allow_duplicate: r.allowDup,
      })));
      setRows((rs) => rs.map((r) => {
        const i = selected.findIndex((s) => s.p.token === r.p.token);
        return i >= 0 ? { ...r, result: res[i] } : r;
      }));
      dataChanged();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); }
  };
  const applyDefaults = () => setRows((rs) => rs.map((r) => (r.result?.status === "imported" ? r : { ...r, section: defaults.section, category: defaults.category, tags: [...new Set([...r.tags, ...defaults.tags])] })));

  return (
    <div>

      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles([...e.dataTransfer.files]); }}
        onClick={() => inputRef.current?.click()}
        className={cn("flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors",
          drag ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong")}>
        {busy === "preview" ? <Spinner className="size-6" /> : <Upload className="size-6 text-subtle" />}
        <p className="mt-3 text-[13px] font-medium">Trascina qui i file oppure fai clic per sceglierli</p>
        <p className="mt-1 text-[12px] text-subtle">{ACCEPT.replaceAll(",", ", ")}. Massimo 50 MB per file.</p>
        <input ref={inputRef} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </div>

      {err && <div className="mt-4"><ErrorBox message={err} /></div>}
      {failed.length > 0 && (
        <div className="mt-4 rounded-md border border-warn/30 bg-warn/5 px-3 py-2 text-[12px] text-warn">
          {failed.map((f, i) => <div key={i}><b>{f.filename}</b>: {f.error}</div>)}
          <button onClick={() => setFailed([])} className="mt-1 underline cursor-pointer">Nascondi</button>
        </div>
      )}

      {rows.length > 0 && (
        <>
          <Card title="Valori predefiniti per tutti i file" className="mt-6" action={<Button size="sm" onClick={applyDefaults}>Applica a tutti</Button>}>
            <div className="grid gap-3 p-4 md:grid-cols-3">
              <Field label="Cartella di destinazione">
                <Select className="w-full" value={defaults.section} onChange={(e) => setDefaults({ ...defaults, section: e.target.value })}>
                  {meta.sections.filter((s) => !["99_ASSETS", "00_SYSTEM"].includes(s.key)).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </Select>
              </Field>
              <Field label="Categoria"><Input list="imp-cats" value={defaults.category} onChange={(e) => setDefaults({ ...defaults, category: e.target.value })} /></Field>
              <Field label="Tag"><TagEditor tags={defaults.tags} onChange={(tags) => setDefaults({ ...defaults, tags })} /></Field>
            </div>
          </Card>
          <datalist id="imp-cats">{(categories ?? []).map((c) => <option key={c.category} value={c.category} />)}</datalist>

          <div className="mt-4 space-y-3">
            {rows.map((r) => {
              const done = r.result?.status === "imported";
              return (
                <div key={r.p.token} className={cn("rounded-lg border bg-surface", done ? "border-ok/40" : "border-line")}>
                  <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <input type="checkbox" checked={r.include} disabled={done} onChange={(e) => update(r.p.token, { include: e.target.checked })} className="accent-[var(--accent)]" aria-label="Includi" />
                    <TypeIcon type={r.type} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium">{r.p.filename}</div>
                      <div className="text-[11px] text-subtle">{r.p.kind.toUpperCase()}, {kb(r.p.size)}, {r.p.chars.toLocaleString("it-IT")} caratteri estratti</div>
                    </div>
                    {r.p.duplicate_of && !done && <Badge tone="warn" title="Lo stesso file (hash identico) è già stato importato"><AlertTriangle className="size-3" />Già importato: <Link to={docUrl(r.p.duplicate_of.id)} className="underline" onClick={(e) => e.stopPropagation()}>{r.p.duplicate_of.title}</Link></Badge>}
                    {r.p.warnings.map((w, i) => <Badge key={i} tone="warn" title={w}>{w.length > 40 ? `${w.slice(0, 40)}…` : w}</Badge>)}
                    {done && <Badge tone="ok"><CheckCircle2 className="size-3" />Importato</Badge>}
                    {done && r.result?.doc && <Link to={docUrl(r.result.doc.id)} className="text-[12px] text-accent underline">Apri</Link>}
                    {r.result?.status === "duplicate" && <Badge tone="warn">Duplicato: non importato</Badge>}
                    {r.result?.status === "error" && <Badge tone="danger">{r.result.error}</Badge>}
                    {!done && <Button size="icon" variant="ghost" onClick={() => remove(r.p.token)} title="Rimuovi dalla lista" aria-label="Rimuovi"><Trash2 className="size-3.5" /></Button>}
                  </div>
                  {!done && (
                    <div className="grid gap-3 border-t border-line px-4 py-3 md:grid-cols-[2fr_1fr_1fr_1fr]">
                      <Field label="Titolo"><Input value={r.title} onChange={(e) => update(r.p.token, { title: e.target.value })} /></Field>
                      <Field label="Tipo (suggerito)">
                        <Select className="w-full" value={r.type} onChange={(e) => update(r.p.token, { type: e.target.value })}>
                          {meta.types.filter((x) => x !== "system").map((x) => <option key={x} value={x}>{label.type(x)}</option>)}
                        </Select>
                      </Field>
                      <Field label="Cartella">
                        <Select className="w-full" value={r.section} onChange={(e) => update(r.p.token, { section: e.target.value })}>
                          {meta.sections.filter((s) => !["99_ASSETS", "00_SYSTEM"].includes(s.key)).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                        </Select>
                      </Field>
                      <Field label="Certezza">
                        <Select className="w-full" value={r.confidence} onChange={(e) => update(r.p.token, { confidence: e.target.value as Confidence })}>
                          {meta.confidences.map((c) => <option key={c} value={c}>{label.confidence(c)}</option>)}
                        </Select>
                      </Field>
                      <Field label="Categoria"><Input list="imp-cats" value={r.category} onChange={(e) => update(r.p.token, { category: e.target.value })} /></Field>
                      <Field label="Tag" className="md:col-span-2"><TagEditor tags={r.tags} onChange={(tags) => update(r.p.token, { tags })} /></Field>
                      <div className="flex flex-col justify-end gap-1.5 text-[12px]">
                        <label className="flex items-center gap-2 cursor-pointer" title="Il file originale viene copiato in 99_ASSETS e collegato al documento">
                          <input type="checkbox" checked={r.keep} onChange={(e) => update(r.p.token, { keep: e.target.checked })} className="accent-[var(--accent)]" />
                          <Paperclip className="size-3" /> Conserva l'originale
                        </label>
                        {r.p.duplicate_of && (
                          <label className="flex items-center gap-2 text-warn cursor-pointer">
                            <input type="checkbox" checked={r.allowDup} onChange={(e) => update(r.p.token, { allowDup: e.target.checked, include: e.target.checked || r.include })} className="accent-[var(--accent)]" /> Importa comunque
                          </label>
                        )}
                      </div>
                      <div className="md:col-span-4">
                        <button onClick={() => setOpen(open === r.p.token ? null : r.p.token)} className="text-[12px] text-subtle hover:text-fg cursor-pointer">{open === r.p.token ? "Nascondi anteprima" : "Mostra anteprima del testo estratto"}</button>
                        {open === r.p.token && <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-bg/40 p-3 font-mono text-[12px] text-muted">{r.p.preview || "(nessun testo estratto)"}{r.p.chars > r.p.preview.length ? "\n…" : ""}</pre>}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="sticky bottom-0 mt-4 flex items-center justify-between gap-3 border-t border-line bg-bg/90 py-3 backdrop-blur">
            <span className="text-[12px] text-muted">{selected.length} di {pending.length} file selezionati. Gli originali PDF, DOCX, CSV e JSON vanno in <code>99_ASSETS/</code>.</span>
            <div className="flex gap-2">
              {rows.some((r) => r.result?.status === "imported") && <Button variant="ghost" onClick={() => setRows((rs) => rs.filter((r) => r.result?.status !== "imported"))}>Pulisci importati</Button>}
              <Button variant="primary" disabled={!selected.length || !!busy} onClick={commit}>{busy === "commit" ? <Spinner /> : <FileUp className="size-3.5" />} Importa {selected.length || ""}</Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
