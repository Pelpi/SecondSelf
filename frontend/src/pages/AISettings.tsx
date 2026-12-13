import { useState } from "react";
import { CheckCircle2, CircleAlert, Globe, HardDrive, KeyRound, Plug, RefreshCw, Trash2 } from "lucide-react";
import { ai, MODE_LABEL, type AIStatus, type Generation, type ProviderInfo, type TryResult } from "../lib/ai";
import { useMeta } from "../lib/meta";
import { useApi } from "../lib/useApi";
import { cn, formatStamp } from "../lib/utils";
import { useApproval } from "../components/Approval";
import { Badge, Button, Card, ConfirmDialog, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select, Spinner } from "../components/ui";

const TASK_HELP: Record<string, string> = {
  chat: "Callimaco e le operazioni di sintesi.",
  fast: "Catalogazione e revisione dei collegamenti. Se vuoto usa il modello di conversazione.",
  advanced: "Estrazione delle memorie e analisi approfondite. Se vuoto usa il modello di conversazione.",
  embedding: "Vettori per la ricerca semantica. Se vuoto usa l'indicizzatore locale integrato.",
  local: "Usato in modalità locale quando il modello di conversazione è esterno.",
};

export function AISettingsPage() {
  const { data: s, reload, setData, error } = useApi(ai.status);
  const meta = useMeta();
  const run = useApproval();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const act = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key); setErr(null); setMsg(null);
    try { await fn(); await reload(); if (ok) setMsg(ok); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  if (error) return <div className="mx-auto max-w-4xl px-8 py-8"><ErrorBox message={error} /></div>;
  if (!s) return <div className="py-16"><Loading /></div>;
  const sections = meta?.sections ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-8 py-8">
      <PageHeader kicker="Impostazioni" title="Callimaco e i suoi strumenti"
        subtitle="Quali modelli usa il castello, cosa può uscire da questo computer e cosa è già uscito. Senza alcun modello, archivio, ricerca e importazione funzionano comunque." />
      {err && <ErrorBox message={err} />}
      {msg && <p className="rounded-[5px] bg-ok/10 px-3 py-2 text-[13px] text-ok">{msg}</p>}

      <Card title="Modalità di privacy">
        <div className="grid gap-px overflow-hidden rounded-b-[6px] bg-line sm:grid-cols-3">
          {s.modes.map((m) => (
            <button key={m} onClick={() => act("mode", async () => setData(await ai.setMode(m)))} aria-pressed={s.mode === m}
              className={cn("flex cursor-pointer flex-col items-start justify-start bg-surface p-4 text-left transition-colors", s.mode === m ? "bg-elevated" : "hover:bg-elevated/50")}>
              <span className="flex items-center gap-2">
                <span className={cn("size-2.5 rounded-full border", s.mode === m ? "border-accent bg-accent" : "border-line-strong")} />
                <span className="font-display text-[19px]">{MODE_LABEL[m]}</span>
              </span>
              <span className="mt-1.5 block text-[12.5px] leading-relaxed text-muted">{s.mode_info[m]}</span>
            </button>
          ))}
        </div>
      </Card>

      <Card title="Provider" action={<Button size="sm" onClick={() => setAdding(true)}><Plug className="size-3.5" /> Aggiungi provider</Button>}>
        {s.providers.length === 0 && (
          <p className="px-4 py-5 text-[13px] text-muted">Nessun provider configurato. Ricerca per parole chiave, Catalogo, Context Bridge e manutenzione funzionano comunque.
            Per conversare con Callimaco aggiungi Ollama (tutto resta su questo computer) oppure un servizio esterno.</p>
        )}
        {s.providers.map((p) => <ProviderRow key={p.id} p={p} busy={busy} act={act} />)}
        <p className="px-4 py-2.5 text-[12px] text-subtle">Le chiavi sono conservate {s.secret_backend === "keyring" ? "nel portachiavi del sistema operativo" : "in un file locale leggibile solo dal tuo utente, fuori dall'archivio"}: non finiscono nei documenti, nella sincronizzazione o nei log, e l'interfaccia non le rilegge mai.</p>
      </Card>

      <Card title="Modelli per compito">
        {Object.keys(s.task_labels).map((task) => <TaskRow key={task} task={task} s={s} onSet={(r) => act(`task-${task}`, async () => setData(await ai.setTask(task, r)))} />)}
      </Card>

      <Card title="Cosa può uscire">
        <div className="space-y-4 p-4">
          <Field label="Sezioni mai inviate a servizi esterni">
            <div className="flex flex-wrap gap-1.5">
              {sections.map((sec) => {
                const on = s.excluded_sections.includes(sec.key);
                return <button key={sec.key} aria-pressed={on} onClick={() => act("ex", async () => setData(await ai.settings({
                  excluded_sections: on ? s.excluded_sections.filter((x) => x !== sec.key) : [...s.excluded_sections, sec.key] })))}
                  className={cn("cursor-pointer rounded-full border px-2.5 py-1 text-[12.5px]", on ? "border-danger/50 bg-danger/10 text-danger" : "border-line text-muted hover:border-line-strong")}>
                  {sec.label}</button>;
              })}
            </div>
            <p className="mt-1.5 text-[12px] text-subtle">Anche i documenti con <code>private: true</code> nel frontmatter non vengono mai inviati. In modalità locale nulla esce comunque.</p>
          </Field>
          <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
            <input type="checkbox" className="mt-0.5 accent-[var(--accent)]" checked={s.protect_personal_tower ?? true} disabled={busy === "tower"}
              onChange={(e) => act("tower", async () => setData(await ai.settings({ protect_personal_tower: e.target.checked })))} />
            <span><span className="font-medium">Proteggi la Torre Personale</span>
              <span className="block text-[12px] text-subtle">I documenti assegnati alla Torre Personale (diario, riflessioni, relazioni, obiettivi…) restano solo sui modelli locali, come se fossero privati. Consigliato.</span></span>
          </label>
          <Field label="Massimo di passaggi per richiesta in modalità connessa">
            <Input type="number" min={1} max={60} defaultValue={s.connected_max_sources} className="w-28"
              onBlur={(e) => { const n = Number(e.target.value); if (n && n !== s.connected_max_sources) act("max", async () => setData(await ai.settings({ connected_max_sources: n }))); }} />
          </Field>
        </div>
      </Card>

      <GenerationCard g={s.generation} busy={busy === "gen"} onSave={(g) => act("gen", async () => setData(await ai.settings({ generation: g })), "Parametri di generazione salvati.")} />

      <Card title="Indice della conoscenza">
        <div className="space-y-3 p-4 text-[13px]">
          <p><span className="text-muted">Indicizzatore: </span>{s.embedder.label}
            {s.embedder.local ? <Badge tone="ok" className="ml-2">locale</Badge> : <Badge tone="warn" className="ml-2">esterno</Badge>}
            {!s.embedder.semantic && <Badge className="ml-1.5">lessicale, non semantico</Badge>}</p>
          {!s.embedder.semantic && <p className="text-[12.5px] text-subtle">L'indicizzatore integrato confronta parole, radici e frammenti: trova riformulazioni vicine ma non sinonimi lontani. Per una ricerca davvero semantica assegna un modello di embedding (per esempio <code>nomic-embed-text</code> su Ollama).</p>}
          {s.embed_error && <ErrorBox message={s.embed_error} />}
          <p className="tnum text-muted">{s.index.documents} documenti, {s.index.chunks} passaggi, {s.index.embedded} con vettore per l'indicizzatore attuale.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!!busy} onClick={() => act("sync", ai.sync, "Indice aggiornato.")}>{busy === "sync" ? <Spinner /> : <RefreshCw className="size-3.5" />} Aggiorna</Button>
            {!s.embedder.local && <Button size="sm" disabled={!!busy} onClick={() => act("embed", () => run((approved) => ai.embed(approved)), "Vettori calcolati.")}>Calcola i vettori mancanti</Button>}
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => act("rebuild", ai.rebuild, "Indice ricostruito dai file Markdown.")}>Ricostruisci da zero</Button>
          </div>
          <p className="text-[12px] text-subtle">L'indice è derivato: si può cancellare e ricostruire in qualsiasi momento dai file Markdown, che restano la fonte di verità.</p>
        </div>
      </Card>

      <AuditCard />
      <ProviderDialog open={adding} kinds={s.kinds} onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />
    </div>
  );
}

function ProviderRow({ p, busy, act }: { p: ProviderInfo; busy: string | null; act: (k: string, fn: () => Promise<unknown>, ok?: string) => void }) {
  const [key, setKey] = useState("");
  const [confirm, setConfirm] = useState(false);
  const ok = p.status === "ok";
  return (
    <div className="border-b border-line px-4 py-3 last:border-0">
      <div className="flex flex-wrap items-center gap-2">
        {p.local ? <HardDrive className="size-4 text-ok" /> : <Globe className="size-4 text-warn" />}
        <span className="font-medium">{p.label}</span>
        <span className="text-[12px] text-subtle">{p.kind_label} · {p.base_url}</span>
        <span className="ml-auto flex items-center gap-1 text-[12px]">
          {ok ? <CheckCircle2 className="size-3.5 text-ok" /> : p.status === "error" ? <CircleAlert className="size-3.5 text-danger" /> : null}
          <span className={ok ? "text-ok" : p.status === "error" ? "text-danger" : "text-subtle"}>{ok ? `${p.models.length} modelli` : p.status === "error" ? "Errore" : "Non verificato"}</span>
        </span>
      </div>
      {p.status_detail && !ok && <p className="mt-1 text-[12px] text-danger">{p.status_detail}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!!busy} onClick={() => act(`t-${p.id}`, () => ai.testProvider(p.id), `${p.label}: connessione riuscita.`)}>
          {busy === `t-${p.id}` ? <Spinner /> : <RefreshCw className="size-3.5" />} Verifica connessione</Button>
        {p.needs_key && (
          <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); if (key) act(`k-${p.id}`, async () => { await ai.patchProvider(p.id, { api_key: key }); setKey(""); }, "Chiave salvata."); }}>
            <KeyRound className="size-3.5 text-subtle" />
            <Input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={p.has_key ? "Chiave salvata: incollane una nuova per sostituirla" : "Incolla la chiave API"} className="h-8 w-72 text-[12.5px]" aria-label="Chiave API" />
            <Button size="sm" type="submit" disabled={!key}>Salva</Button>
            {p.has_key && <Button size="sm" variant="ghost" type="button" onClick={() => act(`k-${p.id}`, () => ai.patchProvider(p.id, { clear_key: true }), "Chiave rimossa.")}>Rimuovi la chiave</Button>}
          </form>
        )}
        <Button size="sm" variant="ghost" className="ml-auto text-danger" onClick={() => setConfirm(true)}><Trash2 className="size-3.5" /> Rimuovi</Button>
      </div>
      {ok && p.models.some((m) => m.capabilities.includes("chat")) && <TryModel p={p} />}
      <ConfirmDialog open={confirm} danger title={`Rimuovere ${p.label}?`} confirmLabel="Rimuovi"
        message="Il provider e la sua chiave vengono eliminati da questo computer. I compiti che lo usavano restano senza modello."
        onConfirm={() => act(`r-${p.id}`, () => ai.removeProvider(p.id), "Provider rimosso.")} onClose={() => setConfirm(false)} />
    </div>
  );
}

/** Sends a fixed, non-personal prompt and shows whether the model answers with text. */
function TryModel({ p }: { p: ProviderInfo }) {
  const chat = p.models.filter((m) => m.capabilities.includes("chat"));
  const [model, setModel] = useState(chat.find((m) => /qwen/i.test(m.name))?.name ?? chat[0]?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<TryResult | null>(null);
  const [err, setErr] = useState("");
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
      <span className="text-subtle">Prova la generazione:</span>
      <select className="h-8 rounded-[8px] border border-line bg-surface px-2" value={model} onChange={(e) => setModel(e.target.value)} aria-label="Modello da provare">
        {chat.map((m) => <option key={m.name} value={m.name}>{m.label}</option>)}
      </select>
      <Button size="sm" disabled={busy || !model} onClick={async () => {
        setBusy(true); setErr(""); setRes(null);
        try { setRes(await ai.tryModel(p.id, model)); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      }}>{busy ? <Spinner /> : null} Prova il modello</Button>
      {res && (res.ok
        ? <span className="text-ok">Risponde: «{res.text}» in {(res.ms / 1000).toFixed(1)} s</span>
        : <span className="text-danger">{res.detail || "Nessun testo nella risposta."}</span>)}
      {err && <span className="text-danger">{err}</span>}
    </div>
  );
}

function TaskRow({ task, s, onSet }: { task: string; s: AIStatus; onSet: (r: { provider: string; model: string } | null) => void }) {
  const cap = task === "embedding" ? "embedding" : "chat";
  const cur = s.tasks[task];
  const value = cur ? `${cur.provider}::${cur.model}` : "";
  const opts = s.providers.flatMap((p) => p.models.filter((m) => m.capabilities.includes(cap)).map((m) => ({ v: `${p.id}::${m.name}`, l: `${p.label} · ${m.label}`, local: p.local })));
  if (cur && !opts.some((o) => o.v === value)) opts.unshift({ v: value, l: `${cur.provider} · ${cur.model}`, local: false });
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 last:border-0">
      <div className="w-56 min-w-0">
        <div className="text-[13.5px]">{s.task_labels[task]}</div>
        <div className="text-[11.5px] leading-snug text-subtle">{TASK_HELP[task]}</div>
      </div>
      <Select value={value} onChange={(e) => { const [provider, model] = e.target.value.split("::"); onSet(e.target.value ? { provider, model } : null); }}
        className="h-8 min-w-[260px] flex-1 text-[13px]" aria-label={s.task_labels[task]}>
        <option value="">{task === "embedding" ? "Indicizzatore locale integrato" : "Nessun modello"}</option>
        {opts.map((o) => <option key={o.v} value={o.v}>{o.l}{o.local ? " (locale)" : ""}</option>)}
      </Select>
    </div>
  );
}

function ProviderDialog({ open, kinds, onClose, onDone }: { open: boolean; kinds: AIStatus["kinds"]; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState("ollama");
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const k = kinds[kind];
  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      const p = await ai.addProvider({ kind, label: label || undefined, base_url: url || undefined, api_key: key || undefined });
      setKey("");
      try { await ai.testProvider(p.id); } catch (e) { setErr(`Provider aggiunto, ma la verifica non è riuscita: ${(e as Error).message}`); setBusy(false); return; }
      onDone(); setLabel(""); setUrl("");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={() => { setKey(""); onClose(); }} title="Aggiungi un provider">
      <div className="space-y-3 p-4">
        <Field label="Tipo">
          <Select className="w-full" value={kind} onChange={(e) => { setKind(e.target.value); setUrl(""); }}>
            {Object.entries(kinds).map(([v, x]) => <option key={v} value={v}>{x.label}</option>)}
          </Select>
        </Field>
        <Field label="Nome (facoltativo)"><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={k?.label} /></Field>
        <Field label="Indirizzo"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={k?.base_url || "https://…/v1"} /></Field>
        {(k?.needs_key || kind === "openai_compatible") && (
          <Field label={k?.needs_key ? "Chiave API" : "Chiave API (se richiesta)"}>
            <Input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
          </Field>
        )}
        <p className="text-[12px] text-subtle">Dopo l'aggiunta la connessione viene verificata chiedendo l'elenco dei modelli: nessun documento viene inviato. Nessun provider sostituisce automaticamente un altro in caso di errore.</p>
        {err && <ErrorBox message={err} />}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{err?.startsWith("Provider aggiunto") ? "Chiudi" : "Annulla"}</Button>
          <Button variant="primary" disabled={busy || (k?.needs_key && !key)} onClick={submit}>{busy && <Spinner />} Aggiungi e verifica</Button>
        </div>
      </div>
    </Modal>
  );
}

function AuditCard() {
  const { data, reload } = useApi(ai.audit);
  const [confirm, setConfirm] = useState(false);
  return (
    <Card title="Registro delle operazioni AI" action={data?.length ? <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>Svuota</Button> : undefined}>
      <p className="px-4 pt-3 text-[12px] text-subtle">Ogni operazione registra provider, modello, se è uscita dal computer, quali documenti ha usato e l'esito. Mai chiavi, prompt o testi.</p>
      {!data?.length ? <p className="px-4 py-4 text-[13px] text-muted">Ancora nessuna operazione.</p> : (
        <div className="max-h-[420px] overflow-y-auto">
          {data.map((a) => (
            <div key={a.id} className="grid grid-cols-[130px_1fr_auto] gap-3 border-b border-line px-4 py-2 text-[12.5px] last:border-0">
              <span className="tnum text-subtle">{formatStamp(a.at)}</span>
              <span className="min-w-0">
                <span className="font-medium">{a.operation}</span>
                {a.provider && <span className="text-muted"> · {a.provider}{a.model ? ` · ${a.model}` : ""}</span>}
                {a.sources.length > 0 && <span className="block truncate text-[11.5px] text-subtle">{a.sources.length} documenti: {a.sources.slice(0, 4).join(", ")}{a.sources.length > 4 ? "…" : ""}</span>}
                {a.detail && <span className="block truncate text-[11.5px] text-subtle">{a.detail}</span>}
              </span>
              <span className="flex items-start gap-1.5">
                {a.external ? <Badge tone="warn">esterno</Badge> : <Badge tone="ok">locale</Badge>}
                <Badge tone={a.outcome === "error" || a.outcome === "blocked" ? "danger" : "neutral"}>{a.outcome}</Badge>
              </span>
            </div>
          ))}
        </div>
      )}
      <ConfirmDialog open={confirm} title="Svuotare il registro?" confirmLabel="Svuota" message="Le voci del registro vengono eliminate da questo computer. Non tocca i documenti."
        onConfirm={async () => { await ai.clearAudit(); reload(); }} onClose={() => setConfirm(false)} />
    </Card>
  );
}

/** Generation parameters for local models (Ollama). Empty fields keep the model's own defaults:
 *  nothing here switches model or makes it heavier. */
function GenerationCard({ g, busy, onSave }: { g?: Generation; busy: boolean; onSave: (g: Generation) => void }) {
  const init = g ?? { temperature: 0.3, num_ctx: 4096, keep_alive: "5m", num_predict: 1024, think: false, max_concurrency: 1 };
  const str = (x: number | null | undefined) => (x == null ? "" : String(x));
  const [v, setV] = useState({ temperature: str(init.temperature), num_ctx: str(init.num_ctx), keep_alive: init.keep_alive ?? "",
    num_predict: str(init.num_predict), think: init.think === true ? "on" : init.think === null ? "model" : "off", max_concurrency: String(init.max_concurrency) });
  const num = (x: string) => (x.trim() === "" ? null : Number(x));
  const bad = (v.temperature && !(Number(v.temperature) >= 0 && Number(v.temperature) <= 2))
    || (v.num_ctx && !(Number(v.num_ctx) >= 512 && Number(v.num_ctx) <= 131072))
    || (v.num_predict && !(Number(v.num_predict) >= 16 && Number(v.num_predict) <= 32768))
    || (v.keep_alive && !/^(-1|0|\d+[smh]?)$/.test(v.keep_alive.trim()))
    || !(Number(v.max_concurrency) >= 1 && Number(v.max_concurrency) <= 8);
  const qwen = () => setV({ temperature: "0.3", num_ctx: "4096", keep_alive: "5m", num_predict: "1024", think: "off", max_concurrency: "1" });
  return (
    <Card title="Generazione locale">
      <div className="space-y-4 p-4">
        <p className="text-[12.5px] leading-relaxed text-subtle">Valgono per i modelli Ollama. Lascia vuoto per usare i valori del modello.
          Valori consigliati per qwen3.5:4b su RTX 3060 (12 GB) e 16 GB di RAM: temperatura 0,3, contesto 4096, 1024 token di risposta, ragionamento disattivato, una richiesta alla volta.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Temperatura (0-2)"><Input inputMode="decimal" placeholder="del modello" value={v.temperature} onChange={(e) => setV({ ...v, temperature: e.target.value })} /></Field>
          <Field label="Finestra di contesto"><Input inputMode="numeric" placeholder="del modello" value={v.num_ctx} onChange={(e) => setV({ ...v, num_ctx: e.target.value })} /></Field>
          <Field label="Token di risposta"><Input inputMode="numeric" placeholder="del modello" value={v.num_predict} onChange={(e) => setV({ ...v, num_predict: e.target.value })} /></Field>
          <Field label="Ragionamento (think)">
            <select className="h-9 w-full rounded-[8px] border border-line bg-surface px-2 text-[13px]" value={v.think} onChange={(e) => setV({ ...v, think: e.target.value })}>
              <option value="off">Disattivato (consigliato)</option><option value="on">Attivo</option><option value="model">Decide il modello</option>
            </select>
          </Field>
          <Field label="Tieni in memoria"><Input placeholder="es. 5m, 0, -1" value={v.keep_alive} onChange={(e) => setV({ ...v, keep_alive: e.target.value })} /></Field>
          <Field label="Richieste in parallelo"><Input type="number" min={1} max={8} value={v.max_concurrency} onChange={(e) => setV({ ...v, max_concurrency: e.target.value })} /></Field>
        </div>
        <p className="text-[12px] text-subtle">Con il ragionamento attivo il modello «pensa» prima di rispondere e può consumare tutti i token di risposta senza scrivere il testo: il ragionamento non viene mai mostrato come risposta.
          «Tieni in memoria»: per quanto il modello resta caricato dopo l'uso (0 lo scarica subito, -1 lo tiene sempre).</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="primary" disabled={busy || !!bad} onClick={() => onSave({ temperature: num(v.temperature), num_ctx: num(v.num_ctx), num_predict: num(v.num_predict),
            think: v.think === "on" ? true : v.think === "model" ? null : false, keep_alive: v.keep_alive.trim() || null, max_concurrency: Number(v.max_concurrency) })}>
            {busy ? <Spinner /> : null} Salva</Button>
          <Button size="sm" variant="ghost" onClick={qwen}>Valori per qwen3.5:4b</Button>
          {bad && <span className="text-[12px] text-warn">Controlla i valori: temperatura 0-2, contesto 512-131072, token 16-32768, memoria come 30s, 5m, 1h, 0 o -1, parallelo 1-8.</span>}
        </div>
      </div>
    </Card>
  );
}
