import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, FileUp, FolderOpen, History, Paperclip, Sparkles, Trash2, Upload } from "lucide-react";
import { api, docUrl, type Confidence, type ImportClassification, type ImportPreview, type ImportResult, type TowerKey } from "../lib/api";
import { ai } from "../lib/ai";
import { filesFromDrop, hasFiles, takeHandOff, type DroppedFile } from "../lib/drop";
import { allBuildings, towerByKey } from "../lib/towers";
import { activeStructures, useCastle } from "../lib/castle";
import { useApproval } from "../components/Approval";
import { label } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { TypeIcon } from "../lib/types";
import { dataChanged, useApi } from "../lib/useApi";
import { cn } from "../lib/utils";
import { Badge, Button, Card, ErrorBox, Field, Input, PageHeader, Segmented, Select, Spinner, TagEditor } from "../components/ui";
import { ConversationImport } from "../components/ConversationImport";

const FALLBACK_ACCEPT = ".md,.markdown,.txt,.pdf,.docx,.json,.csv,.zip";
const BATCH = 20; // files per upload request, so a big folder does not become one huge request
interface Row {
  p: ImportPreview; include: boolean; title: string; type: string; section: string; category: string; tags: string[];
  confidence: Confidence; keep: boolean; allowDup: boolean; result?: ImportResult;
  tower: TowerKey | ""; towerWhy: string; ai?: ImportClassification; aiBusy?: boolean; aiErr?: string;
}

const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export function ImportPage() {
  const [kind, setKind] = useState<"files" | "conversations">(() => (new URLSearchParams(location.search).get("kind") === "conversations" ? "conversations" : "files"));
  return (
    <div className="mx-auto max-w-[1200px] px-8 py-8">
      <PageHeader kicker="Il castello" title="La Camera d'Ingresso"
        subtitle={kind === "files" ? "Porta nel castello file, cartelle intere o archivi ZIP. Ogni file viene controllato (integrità, impronta, duplicati), estratto e mostrato in anteprima in locale; scegli tu la torre e i metadati prima di salvarlo. L'originale si può sempre conservare."
          : "Conversazioni esportate da ChatGPT, Claude o Gemini. Analizzate in locale, con anteprima e controllo dei duplicati."}
        actions={<Segmented value={kind} onChange={setKind} options={[{ value: "files", label: "Documenti" }, { value: "conversations", label: "Conversazioni AI" }]} />} />
      {kind === "files" ? <FileImport /> : <ConversationImport />}
    </div>
  );
}

function FileImport() {
  const castle = useCastle();
  const buildingOptions = allBuildings().filter((t) => !castle || activeStructures(castle).some((s) => s.slug === t.key));
  const meta = useMeta();
  const run = useApproval();
  const [rows, setRows] = useState<Row[]>([]);
  const [failed, setFailed] = useState<{ filename: string; error: string }[]>([]);
  const [busy, setBusy] = useState<"preview" | "commit" | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [defaults, setDefaults] = useState({ section: "03_KNOWLEDGE", category: "", tags: [] as string[] });
  const [open, setOpen] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const { data: categories } = useApi(api.categories);
  const { data: formats } = useApi(api.importFormats);
  const { data: waiting, reload: reloadWaiting } = useApi(api.importPending);
  const accept = formats ? [...formats.accept, ...formats.archives].join(",") : FALLBACK_ACCEPT;

  const toRow = (p: ImportPreview, tower: TowerKey | null): Row => {
    const s = p.suggested_tower;
    const t: TowerKey | "" = tower ?? s?.tower ?? "";
    return {
      p, include: !p.duplicate_of, title: p.title, type: p.suggested_type, section: defaults.section || p.suggested_section,
      category: defaults.category, tags: [...defaults.tags], confidence: "extracted" as Confidence,
      keep: p.keep_attachment_default || !!p.keep_attachment_required, allowDup: false,
      tower: t, towerWhy: tower ? "Torre su cui hai rilasciato il file." : s ? s.reason : "",
    };
  };

  const addFiles = async (files: DroppedFile[], tower: TowerKey | null = null) => {
    if (!files.length) return;
    setBusy("preview"); setErr(null); setProgress({ done: 0, total: files.length });
    try {
      for (let i = 0; i < files.length; i += BATCH) {
        const res = await api.importPreview(files.slice(i, i + BATCH));
        setFailed((f) => [...f, ...res.filter((r) => !r.ok).map((r) => ({ filename: r.filename, error: r.error ?? "errore" }))]);
        setRows((prev) => [...prev, ...res.filter((r) => r.ok).map((p) => toRow(p, tower))]);
        setProgress({ done: Math.min(i + BATCH, files.length), total: files.length });
      }
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); setProgress(null); reloadWaiting(); }
  };
  // files dropped on the castle or on a tower arrive here with that tower proposed
  useEffect(() => { const h = takeHandOff(); if (h) addFiles(h.files, h.tower); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = new Set(rows.map((r) => r.p.token));
  const resumable = (waiting ?? []).filter((p) => !shown.has(p.token));
  const resume = () => setRows((prev) => [...prev, ...resumable.map((p) => toRow(p, null))]);

  const update = (token: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.p.token === token ? { ...r, ...patch } : r)));
  const remove = async (token: string) => { setRows((rs) => rs.filter((r) => r.p.token !== token)); api.importDiscard(token).catch(() => {}).finally(reloadWaiting); };
  const pending = rows.filter((r) => !r.result || r.result.status !== "imported");
  const selected = pending.filter((r) => r.include);

  const classify = async (r: Row) => {
    update(r.p.token, { aiBusy: true, aiErr: undefined });
    try {
      const out = await run((approved) => ai.classifyImport(r.p.token, approved));
      update(r.p.token, { aiBusy: false, ai: out ?? undefined, aiErr: out ? undefined : "Operazione non approvata." });
    } catch (e) { update(r.p.token, { aiBusy: false, aiErr: e instanceof Error ? e.message : String(e) }); }
  };
  const applyAI = (r: Row) => {
    const a = r.ai!;
    update(r.p.token, {
      tower: a.tower ?? r.tower, towerWhy: a.tower ? `Proposta di Callimaco (${a.model}): ${a.reason}` : r.towerWhy,
      type: a.type && meta.types.includes(a.type) ? a.type : r.type, category: a.category ?? r.category,
      tags: [...new Set([...r.tags, ...a.tags])], ai: undefined,
    });
  };

  const commit = async () => {
    setBusy("commit"); setErr(null);
    try {
      const res = await api.importCommit(selected.map((r) => ({
        token: r.p.token, title: r.title.trim() || r.p.filename, type: r.type, section: r.section,
        category: r.category.trim() || null, tags: r.tags, confidence: r.confidence, keep_attachment: r.keep, allow_duplicate: r.allowDup,
        tower: r.tower || null,
      })));
      setRows((rs) => rs.map((r) => {
        const i = selected.findIndex((s) => s.p.token === r.p.token);
        return i >= 0 ? { ...r, result: res[i] } : r;
      }));
      dataChanged();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); reloadWaiting(); }
  };
  const applyDefaults = () => setRows((rs) => rs.map((r) => (r.result?.status === "imported" ? r : { ...r, section: defaults.section, category: defaults.category, tags: [...new Set([...r.tags, ...defaults.tags])] })));
  const pickFiles = (list: FileList | null) => addFiles(Array.from(list ?? []).map((f) => Object.assign(f, { relPath: f.webkitRelativePath || f.name })));

  return (
    <div>

      <div
        onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); setDrag(true); } }}
        onDragLeave={() => setDrag(false)}
        onDrop={async (e) => { e.preventDefault(); setDrag(false); addFiles(await filesFromDrop(e.dataTransfer)); }}
        className={cn("flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors",
          drag ? "border-accent bg-accent-soft" : "border-line")}>
        {busy === "preview" ? <Spinner className="size-6" /> : <Upload className="size-6 text-subtle" />}
        <p className="mt-3 text-[14px] font-medium">{progress ? `Controllo ed estrazione: ${progress.done} di ${progress.total} file…` : "Trascina qui file, cartelle o archivi ZIP"}</p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <Button size="sm" onClick={() => inputRef.current?.click()} disabled={!!busy}><Upload className="size-3.5" /> Scegli file</Button>
          <Button size="sm" onClick={() => folderRef.current?.click()} disabled={!!busy}><FolderOpen className="size-3.5" /> Scegli una cartella</Button>
        </div>
        <p className="mt-3 max-w-2xl text-[12px] leading-relaxed text-subtle">
          Markdown, testo, PDF, Word, Excel, JSON e JSONL, CSV, HTML, SVG, immagini, audio, video, codice sorgente e archivi ZIP.
          {" "}Nelle cartelle si saltano .git, node_modules e simili.
          {formats && (formats.ocr ? " OCR delle immagini disponibile." : " OCR non installato: delle immagini si salvano l'originale e i dati tecnici.")}
          {" "}Audio e video: conservati con i loro dati, senza trascrizione automatica.
        </p>
        {formats && (
          <details className="mt-2 max-w-2xl text-[11.5px] text-subtle">
            <summary className="cursor-pointer hover:text-fg">Tutte le estensioni accettate</summary>
            <p className="mt-1 font-mono leading-relaxed">{[...formats.accept, ...formats.archives].join(" ")}</p>
          </details>
        )}
        <input ref={inputRef} type="file" multiple accept={accept} className="hidden" onChange={(e) => { pickFiles(e.target.files); e.target.value = ""; }} />
        <input ref={folderRef} type="file" multiple className="hidden" onChange={(e) => { pickFiles(e.target.files); e.target.value = ""; }}
          {...({ webkitdirectory: "", directory: "" } as Record<string, string>)} />
      </div>

      {resumable.length > 0 && !busy && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-md border border-line bg-surface px-4 py-3 text-[13px]">
          <History className="size-4 text-subtle" />
          <span className="flex-1 text-muted">{resumable.length === 1 ? "Un file analizzato in precedenza attende" : `${resumable.length} file analizzati in precedenza attendono`} di essere confermati o scartati.</span>
          <Button size="sm" onClick={resume}>Riprendi</Button>
        </div>
      )}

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
                      <div className="truncate text-[11px] text-subtle">{r.p.kind.toUpperCase()}, {kb(r.p.size)}, {r.p.chars.toLocaleString("it-IT")} caratteri estratti{r.p.origin_path && r.p.origin_path !== r.p.filename ? `, da ${r.p.origin_path}` : ""}</div>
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
                      <div className="md:col-span-4 flex flex-wrap items-end gap-3">
                        <Field label="Torre o edificio" className="min-w-[220px]">
                          <Select className="w-full" value={r.tower} onChange={(e) => update(r.p.token, { tower: e.target.value as TowerKey | "", towerWhy: e.target.value ? "Scelta da te." : "" })}>
                            <option value="">Lascia decidere all'archivio</option>
                            {buildingOptions.map((t) => <option key={t.key} value={t.key}>{t.name}{t.system === false ? ` (${t.type})` : ""}</option>)}
                          </Select>
                        </Field>
                        <p className="min-w-0 flex-1 pb-2 text-[12px] text-subtle">
                          {r.tower && <span className="mr-1.5 inline-block size-2 rounded-full align-middle" style={{ background: towerByKey(r.tower)?.hue }} />}
                          {r.towerWhy || "Senza scelta, la torre viene dedotta da sezione, parole e tipo del documento."}
                        </p>
                        <Button size="sm" variant="ghost" onClick={() => classify(r)} disabled={r.aiBusy} title="Chiede al modello configurato una proposta di torre, tipo, categoria e tag. Non applica nulla da solo.">
                          {r.aiBusy ? <Spinner /> : <Sparkles className="size-3.5" />} Proposta di Callimaco
                        </Button>
                      </div>
                      {r.aiErr && <p className="md:col-span-4 text-[12px] text-warn">{r.aiErr}</p>}
                      {r.ai && (
                        <div className="md:col-span-4 flex flex-wrap items-center gap-3 rounded-md border border-line bg-bg/40 px-3 py-2 text-[12.5px]">
                          <Badge tone="info" title="Interpretazione AI: da verificare">Interpretazione AI</Badge>
                          <span className="min-w-0 flex-1 text-muted">
                            {r.ai.tower ? towerByKey(r.ai.tower)?.name : "Nessuna torre"}{r.ai.type ? `, ${label.type(r.ai.type)}` : ""}{r.ai.category ? `, ${r.ai.category}` : ""}{r.ai.tags.length ? `, #${r.ai.tags.join(" #")}` : ""}.
                            {r.ai.reason && <> {r.ai.reason}</>} <span className="text-subtle">({r.ai.model}{r.ai.external ? ", esterno" : ", locale"})</span>
                          </span>
                          <Button size="sm" onClick={() => applyAI(r)}>Applica</Button>
                          <Button size="sm" variant="ghost" onClick={() => update(r.p.token, { ai: undefined })}>Ignora</Button>
                        </div>
                      )}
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
                          <input type="checkbox" checked={r.keep || !!r.p.keep_attachment_required} disabled={!!r.p.keep_attachment_required} onChange={(e) => update(r.p.token, { keep: e.target.checked })} className="accent-[var(--accent)]" />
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
            <span className="text-[12px] text-muted">{selected.length} di {pending.length} file selezionati. Gli originali conservati vanno in <code>99_ASSETS/</code>; immagini, audio e video sempre.</span>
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
