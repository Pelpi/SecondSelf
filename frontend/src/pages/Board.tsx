import { useCallback, useMemo, useState } from "react";
import { CheckCheck, ClipboardList, Pin } from "lucide-react";
import { api } from "../lib/api";
import { KIND_LABEL, residents } from "../lib/residents";
import { useApi } from "../lib/useApi";
import { Button, Empty, ErrorBox, Loading, PageHeader, Segmented, Select } from "../components/ui";
import { NoticeCard } from "../components/Residents";

/** The Notice Board in the courtyard (board="notice") and the Quest Board (board="quest"). */
export function BoardPage({ board }: { board: "notice" | "quest" }) {
  const [status, setStatus] = useState<"open" | "all" | "accepted" | "rejected" | "archived" | "done">("open");
  const [kind, setKind] = useState("");
  const { data, error, reload } = useApi(() => residents.board(board, status), [board, status]);
  const { data: projects } = useApi(() => api.projects());
  const proj = useMemo(() => (projects?.items ?? []).filter((p) => !p.archived).map((p) => ({ id: p.id, title: p.title })), [projects]);
  const items = (data?.items ?? []).filter((n) => !kind || n.kind === kind);
  const kinds = [...new Set((data?.items ?? []).map((n) => n.kind))];
  const readAll = useCallback(async () => { await residents.readAll(); reload(); }, [reload]);
  const quest = board === "quest";
  return (
    <div className="mx-auto max-w-4xl px-8 py-8">
      <PageHeader kicker={quest ? "La Bacheca delle Attività" : "La Bacheca del Cortile"}
        title={quest ? "Attività suggerite" : "Avvisi e proposte"}
        subtitle={quest
          ? "Attività facoltative, ognuna con il motivo e le fonti. Nessun punteggio: accetti, rimandi o rifiuti."
          : "Scoperte, collegamenti trovati, proposte e compiti completati dagli abitanti. Nulla cambia nell'archivio finché non decidi tu."}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {kinds.length > 1 && (
              <Select value={kind} onChange={(e) => setKind(e.target.value)} className="h-8 text-[12.5px]" aria-label="Tipo">
                <option value="">Tutti i tipi</option>
                {kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k] ?? k}</option>)}
              </Select>
            )}
            <Segmented value={status} onChange={setStatus} options={quest
              ? [{ value: "open", label: "Aperte" }, { value: "done", label: "Fatte" }, { value: "all", label: "Tutte" }]
              : [{ value: "open", label: "Da vedere" }, { value: "accepted", label: "Accettate" }, { value: "archived", label: "Archiviate" }, { value: "all", label: "Tutte" }]} />
            {!quest && !!data?.unread && <Button size="sm" variant="ghost" onClick={readAll}><CheckCheck className="size-3.5" /> Segna tutto come letto</Button>}
          </div>
        } />
      {error && <ErrorBox message={error} />}
      {!data && !error && <Loading />}
      {data && items.length === 0 && (
        <Empty icon={quest ? <ClipboardList className="size-6" /> : <Pin className="size-6" />}>
          {quest ? "Nessuna attività suggerita al momento." : "La bacheca è vuota. Gli abitanti appendono qui le loro proposte dopo il Consiglio o un compito."}
        </Empty>
      )}
      <div className="space-y-3">
        {items.map((n) => <NoticeCard key={n.id} n={n} onChange={reload} projects={proj} />)}
      </div>
    </div>
  );
}
