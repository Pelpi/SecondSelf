import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Copy, Download, FileArchive, Save } from "lucide-react";
import { ai, type BridgeResult } from "../lib/ai";
import { api, docUrl } from "../lib/api";
import { dataChanged, useApi } from "../lib/useApi";
import { cn } from "../lib/utils";
import { Badge, Button, Card, ErrorBox, Field, Loading, PageHeader, Select, Spinner, Textarea } from "../components/ui";

const BUDGETS = [1500, 4000, 8000, 16000, 32000];

export function BridgePage() {
  const { data: opts } = useApi(ai.bridgeOptions);
  const { data: projects } = useApi(() => api.list({ type: "project", limit: 200 }));
  const [goal, setGoal] = useState("");
  const [project, setProject] = useState("");
  const [preset, setPreset] = useState("claude");
  const [format, setFormat] = useState("markdown");
  const [budget, setBudget] = useState(4000);
  const [sections, setSections] = useState<string[] | null>(null);
  const [flags, setFlags] = useState({ include_private: false, include_outdated: false, include_unverified: true });
  const [res, setRes] = useState<BridgeResult | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => { if (opts && !sections) setSections(Object.keys(opts.sections)); }, [opts, sections]);
  const body = () => ({ goal, project_id: project || null, preset, budget, sections, format, ...flags });
  const build = async () => {
    setBusy(true); setErr(null); setDone(null);
    try { const r = await ai.bridge(body()); setRes(r); setText(r.content); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const flash = (m: string) => { setDone(m); setTimeout(() => setDone(null), 2200); };
  const download = (name: string, content: string, type = "text/markdown") => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name; a.click(); URL.revokeObjectURL(a.href);
  };
  const zip = async () => {
    const r = await fetch("/api/ai/bridge/zip", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body()) });
    if (!r.ok) { setErr("Impossibile creare l'archivio."); return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await r.blob()); a.download = "contesto-second-self.zip"; a.click(); URL.revokeObjectURL(a.href);
  };
  if (!opts) return <div className="py-16"><Loading /></div>;
  const ext = format === "json" ? "json" : format === "text" ? "txt" : "md";

  return (
    <div className="mx-auto max-w-[1200px] px-8 py-8">
      <PageHeader kicker="Context Bridge" title="Il Banco dei Messaggeri"
        subtitle="Prepara un pacchetto di contesto da incollare in Claude, ChatGPT o Gemini. Viene costruito qui, senza modelli: decidi tu cosa include e lo puoi modificare prima di copiarlo." />
      <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card title="Il pacchetto">
            <div className="space-y-3 p-4">
              <Field label="A cosa serve"><Textarea rows={2} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Per esempio: aiutami a pianificare il prossimo mese del progetto" /></Field>
              <Field label="Progetto (facoltativo)">
                <Select className="w-full" value={project} onChange={(e) => setProject(e.target.value)}>
                  <option value="">Nessuno in particolare</option>
                  {(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Destinazione"><Select className="w-full" value={preset} onChange={(e) => setPreset(e.target.value)}>{Object.entries(opts.presets).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
                <Field label="Formato"><Select className="w-full" value={format} onChange={(e) => setFormat(e.target.value)}>{opts.formats.map((f) => <option key={f} value={f}>{f === "markdown" ? "Markdown" : f === "text" ? "Testo" : "JSON"}</option>)}</Select></Field>
              </div>
              <Field label="Budget di token">
                <Select className="w-full" value={budget} onChange={(e) => setBudget(Number(e.target.value))}>{BUDGETS.map((b) => <option key={b} value={b}>{b.toLocaleString("it-IT")}</option>)}</Select>
              </Field>
              <Field label="Sezioni">
                <div className="space-y-1">
                  {Object.entries(opts.sections).map(([k, v]) => (
                    <label key={k} className="flex items-center gap-2 text-[13px]">
                      <input type="checkbox" checked={sections?.includes(k) ?? true} onChange={(e) => setSections((s) => e.target.checked ? [...(s ?? []), k] : (s ?? []).filter((x) => x !== k))} /> {v}
                    </label>
                  ))}
                </div>
              </Field>
              <div className="space-y-1 border-t border-line pt-3 text-[13px]">
                <label className="flex items-center gap-2"><input type="checkbox" checked={flags.include_unverified} onChange={(e) => setFlags({ ...flags, include_unverified: e.target.checked })} /> Includi informazioni non verificate</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={flags.include_outdated} onChange={(e) => setFlags({ ...flags, include_outdated: e.target.checked })} /> Includi informazioni superate</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={flags.include_private} onChange={(e) => setFlags({ ...flags, include_private: e.target.checked })} /> Includi documenti privati</label>
              </div>
              <Button variant="primary" className="w-full justify-center" disabled={busy || !sections?.length} onClick={build}>{busy && <Spinner />} Prepara il pacchetto</Button>
            </div>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          {err && <ErrorBox message={err} />}
          {!res ? (
            <div className="parchment rounded-[4px] border border-line p-8 text-[14px] leading-relaxed text-muted">
              Il pacchetto raccoglie profilo, preferenze, obiettivi, progetti, decisioni e conoscenze pertinenti, entro il budget scelto.
              Ogni voce esclusa viene elencata con il motivo. Nulla viene inviato: copi o scarichi tu il risultato.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                <Badge tone={res.estimated_tokens <= res.budget ? "ok" : "warn"}>≈ {res.estimated_tokens.toLocaleString("it-IT")} / {res.budget.toLocaleString("it-IT")} token</Badge>
                <Badge>{res.documents} documenti</Badge>
                {res.empty_sections.length > 0 && <span className="text-subtle">Niente da includere per: {res.empty_sections.join(", ")}</span>}
                <span className="ml-auto flex flex-wrap gap-1.5">
                  <Button size="sm" onClick={() => { navigator.clipboard.writeText(text); flash("Copiato negli appunti."); }}>{done?.startsWith("Copiato") ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} Copia</Button>
                  <Button size="sm" onClick={() => download(`contesto.${ext}`, text, format === "json" ? "application/json" : "text/plain")}><Download className="size-3.5" /> Scarica</Button>
                  <Button size="sm" onClick={zip} title="Un file per sezione, in un archivio"><FileArchive className="size-3.5" /> File separati</Button>
                  <Button size="sm" onClick={async () => { await ai.bridgeSave(goal ? `Contesto: ${goal.slice(0, 60)}` : "Pacchetto di contesto", text, preset); dataChanged(); flash("Salvato nella biblioteca, in 14_AI_CONTEXT."); }}><Save className="size-3.5" /> Salva</Button>
                </span>
              </div>
              {done && <p className="text-[12.5px] text-ok">{done}</p>}
              <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={24} className="font-mono text-[12.5px] leading-relaxed" aria-label="Contenuto del pacchetto" />
              {text !== res.content && <p className="text-[12px] text-subtle">Hai modificato il testo: copia, download e salvataggio usano la tua versione. «File separati» usa la versione generata.</p>}
              <p className="text-[12px] text-subtle">{res.note}</p>
              <Card title="Cosa contiene">
                <div className="max-h-72 divide-y divide-line overflow-y-auto">
                  {res.items.map((it) => (
                    <div key={it.doc_id + it.section} className="flex items-center gap-3 px-4 py-1.5 text-[12.5px]">
                      <span className="w-28 shrink-0 text-subtle">{opts.sections[it.section] ?? it.section}</span>
                      <Link to={docUrl(it.doc_id)} className="min-w-0 flex-1 truncate hover:underline">{it.title}</Link>
                      {it.truncated && <Badge>accorciato</Badge>}
                      <span className="truncate text-subtle">{it.reason}</span>
                    </div>
                  ))}
                </div>
              </Card>
              {res.excluded.length > 0 && (
                <Card title={`Escluso (${res.excluded.length})`}>
                  <div className="max-h-60 divide-y divide-line overflow-y-auto">
                    {res.excluded.map((x, i) => (
                      <div key={x.doc_id + i} className={cn("flex items-center gap-3 px-4 py-1.5 text-[12.5px]")}>
                        <Link to={docUrl(x.doc_id)} className="min-w-0 flex-1 truncate hover:underline">{x.title}</Link>
                        <span className="text-subtle">{x.why}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
