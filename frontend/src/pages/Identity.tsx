import { useCallback } from "react";
import { Link } from "react-router-dom";
import { CircleDashed, Plus } from "lucide-react";
import { api } from "../lib/api";
import { label } from "../lib/i18n";
import { useMeta } from "../lib/meta";
import { useShell } from "../lib/shell";
import { useApi, useDataChanged } from "../lib/useApi";
import { Card, ConfidenceBadge, DocRow, Empty, PageHeader, Spinner } from "../components/ui";

export function Identity() {
  const meta = useMeta();
  const { openNew } = useShell();
  const { data, reload } = useApi(() => api.list({ limit: 2000, sort: "title" }));
  useDataChanged(useCallback(() => { reload(); }, [reload]));
  if (!data) return <div className="py-16 flex justify-center"><Spinner /></div>;

  const byAspect = (a: string) => data.filter((d) => d.identity_aspect === a);
  const unassigned = data.filter((d) => d.section === "01_IDENTITY" && !d.identity_aspect);
  const covered = meta.identity_aspects.filter((a) => byAspect(a).length).length;

  return (
    <div className="mx-auto max-w-6xl px-8 py-8 animate-in">
      <PageHeader
        title="La mia identità"
        subtitle={`${covered} aspetti su ${meta.identity_aspects.length} documentati. Le lacune sono mostrate come tali: nulla viene dedotto.`}
      />
      <div className="grid gap-3 md:grid-cols-2">
        {meta.identity_aspects.map((a) => {
          const docs = byAspect(a);
          return (
            <section key={a} className="rounded-lg border border-line bg-surface">
              <header className="flex items-center justify-between px-4 h-10 border-b border-line">
                <h2 className="text-[13px] font-medium">{label.aspect(a)}</h2>
                <button
                  onClick={() => openNew({ type: "fact", section: "01_IDENTITY", identity_aspect: a, title: label.aspect(a) })}
                  className="flex items-center gap-1 text-[12px] text-subtle hover:text-fg cursor-pointer"
                >
                  <Plus className="size-3" /> Aggiungi
                </button>
              </header>
              {docs.length ? docs.map((d) => (
                <Link key={d.path} to={`/doc/${encodeURIComponent(d.id)}`} className="block px-4 py-2.5 border-b border-line last:border-0 hover:bg-elevated/60">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-medium truncate">{d.title}</span>
                    <ConfidenceBadge value={d.confidence} />
                  </div>
                  <p className="text-[12px] text-subtle line-clamp-2 mt-0.5">{d.excerpt}</p>
                </Link>
              )) : (
                <div className="flex items-center gap-2 px-4 py-3 text-[12px] text-subtle">
                  <CircleDashed className="size-3.5" /> Informazione mancante
                </div>
              )}
            </section>
          );
        })}
      </div>
      <Card title="Altri documenti in 01_IDENTITY" className="mt-6">
        {unassigned.length ? unassigned.map((d) => <DocRow key={d.path} doc={d} />) : <Empty>Nessuno.</Empty>}
      </Card>
      <p className="mt-4 text-[12px] text-subtle">
        La generazione assistita del profilo (proposte di aggiornamento basate sulla conoscenza esistente, da approvare una per una) arriva con l'integrazione AI nella Fase 3.
      </p>
    </div>
  );
}
