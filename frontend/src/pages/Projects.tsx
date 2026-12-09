import { useCallback } from "react";
import { Plus } from "lucide-react";
import { api } from "../lib/api";
import { label, t } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { useShell } from "../lib/shell";
import { useApi, useDataChanged } from "../lib/useApi";
import { Button, Card, DocRow, PageHeader, Spinner } from "../components/ui";

const ORDER = ["active", "planned", "idea", "on_hold", "unknown", "completed", "abandoned"];

export function Projects() {
  const meta = useMeta();
  const { openNew } = useShell();
  const { data, reload } = useApi(() => api.list({ type: "project", limit: 2000 }));
  useDataChanged(useCallback(() => { reload(); }, [reload]));
  const statuses = [...ORDER, ...meta.project_statuses.filter((s) => !ORDER.includes(s))];
  const other = (data ?? []).filter((d) => !statuses.includes(d.status ?? ""));
  return (
    <div className="mx-auto max-w-6xl px-8 py-8 animate-in">
      <PageHeader title={t().nav.projects} subtitle="Raggruppati per stato. Lo stato si cambia dalla pagina del progetto (ogni modifica resta nello storico)."
        actions={<Button onClick={() => openNew({ type: "project", section: "04_PROJECTS" })}><Plus className="size-3.5" /> Nuovo progetto</Button>} />
      {!data ? <div className="py-16 flex justify-center"><Spinner /></div> : (
        <div className="space-y-4">
          {statuses.map((s) => {
            const docs = data.filter((d) => d.status === s);
            if (!docs.length) return null;
            return <Card key={s} title={`${label.status(s)} · ${docs.length}`}>{docs.map((d) => <DocRow key={d.path} doc={d} showSection />)}</Card>;
          })}
          {other.length > 0 && <Card title={`Senza stato · ${other.length}`}>{other.map((d) => <DocRow key={d.path} doc={d} showSection />)}</Card>}
          {data.length === 0 && <Card><div className="p-6 text-center text-[13px] text-subtle">Nessun progetto.</div></Card>}
        </div>
      )}
    </div>
  );
}
