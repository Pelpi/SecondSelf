import { useCallback, useState } from "react";
import { Check } from "lucide-react";
import { api, type DocSummary } from "../lib/api";
import { useApi, useDataChanged, dataChanged } from "../lib/useApi";
import { QuickCapture } from "../components/QuickCapture";
import { Button, Card, DocRow, Empty, ErrorBox, PageHeader, Spinner } from "../components/ui";

export function Inbox() {
  const pending = useApi(() => api.list({ section: "12_INBOX", status: "unprocessed", limit: 1000 }));
  const done = useApi(() => api.list({ section: "12_INBOX", status: "processed", limit: 50 }));
  const [err, setErr] = useState<string | null>(null);
  useDataChanged(useCallback(() => { pending.reload(); done.reload(); }, [])); // eslint-disable-line react-hooks/exhaustive-deps

  const markProcessed = async (d: DocSummary) => {
    try {
      const full = await api.get(d.id);
      await api.update(d.id, { base_hash: full.hash, frontmatter: { ...full.frontmatter, status: "processed" }, body: full.body, change_reason: "Inbox: segnato come elaborato" });
      dataChanged();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <div className="mx-auto max-w-4xl px-8 py-8 animate-in">
      <PageHeader title="Inbox" subtitle="Materiale grezzo da elaborare: aprilo, classificalo (tipo, sezione) o segnalo come elaborato." />
      <QuickCapture />
      {err && <div className="mt-3"><ErrorBox message={err} /></div>}
      <Card title={`Da elaborare${pending.data ? ` · ${pending.data.length}` : ""}`} className="mt-6">
        {!pending.data ? <div className="py-8 flex justify-center"><Spinner /></div> : pending.data.length ? pending.data.map((d) => (
          <DocRow key={d.path} doc={d} right={
            <Button size="sm" variant="ghost" title="Segna come elaborato" onClick={(e) => { e.preventDefault(); markProcessed(d); }}><Check className="size-3.5" /></Button>
          } />
        )) : <Empty>Inbox vuota.</Empty>}
      </Card>
      {done.data && done.data.length > 0 && (
        <Card title="Elaborati di recente" className="mt-4">{done.data.map((d) => <DocRow key={d.path} doc={d} />)}</Card>
      )}
      <p className="mt-4 text-[12px] text-subtle">L'importazione di file (PDF, DOCX, conversazioni AI…) con revisione e approvazione arriva nella Fase 3.</p>
    </div>
  );
}
