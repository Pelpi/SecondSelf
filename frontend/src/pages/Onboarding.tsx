import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Sparkles } from "lucide-react";
import { api, docUrl } from "../lib/api";
import { label } from "../lib/i18n";
import { TypeIcon } from "../lib/types";
import { dataChanged, useApi } from "../lib/useApi";
import { cn } from "../lib/utils";
import { Badge, Button, ErrorBox, Loading, PageHeader } from "../components/ui";

/** Optional onboarding: proposes draft documents and categories. Nothing is written until the user confirms. */
export function Onboarding() {
  const { data, reload } = useApi(api.onboarding);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [created, setCreated] = useState<string[]>([]);
  if (!data) return <Loading />;

  const toggle = (k: string) => setPicked((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const apply = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await api.onboardingApply([...picked]);
      setCreated((c) => [...c, ...r.created]); setPicked(new Set()); dataChanged(); await reload();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const groups: [string, string, typeof data][] = [
    ["known", "Bozze da informazioni preliminari", data.filter((c) => c.group === "known")],
    ["topic", "Argomenti suggeriti (documenti vuoti con domande guida)", data.filter((c) => c.group === "topic")],
  ];

  return (
    <div className="mx-auto max-w-4xl px-8 py-8 animate-in">
      <PageHeader title="Primi passi" subtitle="Facoltativo. Scegli quali bozze creare: ogni documento nasce con certezza “Da verificare” e nessun dettaglio personale viene inventato. Puoi tornare qui quando vuoi." />
      {created.length > 0 && (
        <div className="mb-5 flex items-center gap-2 rounded-md border border-ok/30 bg-ok/5 px-3 py-2 text-[13px] text-ok">
          <CheckCircle2 className="size-4" /> {created.length} bozze create. Aprile per confermare, correggere o eliminare il contenuto.
        </div>
      )}
      {groups.map(([key, title, items]) => (
        <section key={key} className="mb-8">
          <h2 className="mb-3 text-[12px] font-medium uppercase tracking-wider text-subtle">{title}</h2>
          <div className="overflow-hidden rounded-lg border border-line bg-surface">
            {items.map((c) => (
              <div key={c.key} className={cn("border-b border-line last:border-0", c.exists && "bg-elevated/30")}>
                <div className="flex items-center gap-3 px-4 py-3">
                  <input type="checkbox" disabled={c.exists} checked={c.exists || picked.has(c.key)} onChange={() => toggle(c.key)} className="accent-[var(--accent)]" aria-label={c.title} />
                  <TypeIcon type={c.type} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium">{c.title}</div>
                    <div className="text-[11px] text-subtle">{label.type(c.type)} · {c.folder} · {c.description}</div>
                  </div>
                  {c.exists ? <Link to={docUrl(c.key)}><Badge tone="ok">Già presente · apri</Badge></Link>
                    : <button onClick={() => setOpen(open === c.key ? null : c.key)} className="text-[12px] text-subtle hover:text-fg cursor-pointer">{open === c.key ? "Chiudi" : "Anteprima"}</button>}
                </div>
                {open === c.key && <pre className="mx-4 mb-3 max-h-60 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-bg/40 p-3 font-mono text-[12px] text-muted">{c.preview}</pre>}
              </div>
            ))}
          </div>
        </section>
      ))}
      {err && <ErrorBox message={err} />}
      <div className="sticky bottom-0 flex items-center justify-between border-t border-line bg-bg/90 py-3 backdrop-blur">
        <span className="flex items-center gap-2 text-[12px] text-muted"><Sparkles className="size-3.5" /> {picked.size} selezionati</span>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => setPicked(new Set(data.filter((c) => !c.exists).map((c) => c.key)))}>Seleziona tutti</Button>
          <Button variant="primary" disabled={!picked.size || busy} onClick={apply}>Crea {picked.size || ""} bozze</Button>
        </div>
      </div>
    </div>
  );
}
