import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import { api } from "../lib/api";
import { useApi, dataChanged } from "../lib/useApi";
import { relativeTime } from "../lib/utils";
import { Badge, Button, Card, Loading, PageHeader } from "../components/ui";

function Row({ k, v, mono }: { k: string; v: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-start gap-4 px-4 py-2.5 border-b border-line last:border-0 text-[13px]">
      <span className="w-48 shrink-0 text-muted">{k}</span>
      <span className={mono ? "font-mono text-[12px] break-all" : ""}>{v}</span>
    </div>
  );
}

export function SettingsPage({ theme, toggleTheme }: { theme: string; toggleTheme: () => void }) {
  const { data: s, reload } = useApi(api.status);
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(async (what: "scan" | "rebuild") => {
    setBusy(what);
    try { await (what === "scan" ? api.scan() : api.rebuild()); await reload(); dataChanged(); } finally { setBusy(null); }
  }, [reload]);
  if (!s) return <div className="py-16"><Loading /></div>;
  const problems = s.conflicts.length + s.errors.length + s.duplicate_ids.length;

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-8 py-8">
      <PageHeader kicker="Impostazioni" title="Amministrazione" subtitle="Archiviazione, indicizzazione, sincronizzazione e privacy." />

      <Card title="Archiviazione">
        <Row k="Vault (sincronizzata)" v={s.vault_dir} mono />
        <Row k="Stato locale (non sincronizzato)" v={s.state_dir} mono />
        <Row k="Indice SQLite" v={s.index_db} mono />
        <Row k="Nome dispositivo" v={s.device_name} />
        <div className="px-4 py-2.5 text-[12px] text-subtle">
          I percorsi si cambiano con le variabili <code>SECOND_SELF_VAULT</code>, <code>SECOND_SELF_STATE</code>, <code>SECOND_SELF_DEVICE</code> (vedi <code>.env.example</code>) oppure nel file <code>settings.json</code> della cartella di stato locale. Riavvia l'app dopo la modifica.
        </div>
      </Card>

      <Card title="Indice e sincronizzazione" action={
        <div className="flex gap-2">
          <Button size="sm" onClick={() => run("scan")} disabled={!!busy}><RefreshCw className={`size-3 ${busy === "scan" ? "animate-spin" : ""}`} /> Scansiona ora</Button>
          <Button size="sm" onClick={() => run("rebuild")} disabled={!!busy}>{busy === "rebuild" ? "Ricostruzione…" : "Ricostruisci indice"}</Button>
        </div>
      }>
        <Row k="Stato" v={<span className="flex items-center gap-1.5">{problems ? <AlertTriangle className="size-3.5 text-warn" /> : <CheckCircle2 className="size-3.5 text-ok" />}{problems ? `${problems} elementi da verificare` : "Tutto in ordine"}</span>} />
        <Row k="File indicizzati" v={s.documents} />
        <Row k="Ultima scansione" v={`${relativeTime(s.index.last_scan_at)}, in ${s.index.last_scan_ms ?? "—"} ms, ${s.index.last_changes} modifiche`} />
        <Row k="Controllo modifiche esterne" v={`ogni ${s.scan_interval} s`} />
        {s.conflicts.length > 0 && (
          <div className="px-4 py-3 border-t border-line">
            <div className="text-[12px] font-medium text-warn mb-1">Conflitti di sincronizzazione (Syncthing)</div>
            <p className="text-[12px] text-muted mb-2">Due computer hanno modificato lo stesso file. Entrambe le versioni sono conservate: confrontale con un editor, riporta le differenze nell'originale ed elimina il file di conflitto.</p>
            {s.conflicts.map((c) => <div key={c.path} className="font-mono text-[12px]">{c.path}</div>)}
          </div>
        )}
        {s.errors.length > 0 && (
          <div className="px-4 py-3 border-t border-line">
            <div className="text-[12px] font-medium text-danger mb-1">File con errori</div>
            {s.errors.map((e) => <div key={e.path} className="text-[12px]"><span className="font-mono">{e.path}</span> — {e.error}</div>)}
          </div>
        )}
        {s.duplicate_ids.length > 0 && (
          <div className="px-4 py-3 border-t border-line">
            <div className="text-[12px] font-medium text-warn mb-1">ID duplicati</div>
            {s.duplicate_ids.map((d) => <div key={d.id} className="text-[12px]"><span className="font-mono">{d.id}</span>: {d.paths}</div>)}
          </div>
        )}
      </Card>

      <Card title="Aspetto e lingua">
        <Row k={`Tema: ${theme === "dark" ? "scuro" : "chiaro"}`} v={<Button size="sm" onClick={toggleTheme}>{theme === "dark" ? "Passa al tema chiaro" : "Passa al tema scuro"}</Button>} />
        <Row k="Lingua" v="Italiano (l'interfaccia è predisposta per altre lingue)" />
      </Card>

      <Card title="AI e privacy">
        <Row k="Modalità AI" v={<Badge tone={s.ai_mode === "local" ? "ok" : "warn"}>{({ local: "Locale", assisted: "Assistita", connected: "Connessa" } as Record<string, string>)[s.ai_mode]}</Badge>} />
        <Row k="Telemetria" v="Nessuna. Nessun account richiesto." />
        <Row k="Rete" v="Il backend ascolta solo su 127.0.0.1 (non accessibile da altri dispositivi)." />
        <div className="px-4 py-2.5 text-[12px] text-subtle">Provider, modelli, sezioni escluse e registro delle operazioni si gestiscono in <Link to="/ai" className="underline">Modelli e privacy AI</Link>. Le chiavi API restano nella cartella di stato locale o nel portachiavi del sistema.</div>
      </Card>

      <Card title="Avvertenze sulla sincronizzazione">
        <ul className="list-disc pl-8 pr-4 py-3 space-y-1 text-[12px] text-muted">
          <li>Non modificare lo stesso documento contemporaneamente su due computer: Syncthing creerà un file di conflitto.</li>
          <li>Prima di passare all'altro computer, attendi che Syncthing indichi “Aggiornato”.</li>
          <li>Se un documento cambia sul disco mentre lo stai modificando, il salvataggio viene rifiutato e la tua versione viene salvata in <code>00_SYSTEM/_conflicts/</code>.</li>
          <li>L'indice SQLite è locale a ogni computer e si ricostruisce dai file Markdown: non sincronizzarlo.</li>
        </ul>
      </Card>
    </div>
  );
}
