import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, Link2, Sparkles, X } from "lucide-react";
import { ai, type Candidate, type RelationCandidate } from "../lib/ai";
import { docUrl } from "../lib/api";
import { label } from "../lib/i18n";
import { dataChanged, useApi } from "../lib/useApi";
import { useApproval } from "../components/Approval";
import { Badge, Button, Card, Empty, ErrorBox, Loading, PageHeader, Segmented, Select, Spinner } from "../components/ui";

const GROUPS: Record<string, string> = {
  inbox: "Nell'inbox, da catalogare", uncategorized: "Senza categoria", untagged: "Senza tag", incomplete: "Metadati incompleti",
  orphans: "Isolati, senza collegamenti", duplicates: "Possibili duplicati", outdated_projects: "Progetti fermi",
  contradictions: "Contraddizioni", memory_candidates: "Memorie da rivedere", relation_candidates: "Collegamenti proposti",
  organize_candidates: "Catalogazioni proposte", unprocessed_for_memory: "Mai analizzati per le memorie",
};
const RELATIONS = ["related", "inspired_by", "part_of", "supports", "contradicts", "depends_on", "derived_from", "mentions", "affects", "uses", "involves"];

export function MaintenancePage() {
  const [tab, setTab] = useState<"checks" | "relations" | "organize" | "explore">(() => (new URLSearchParams(location.search).get("tab") as "relations") ?? "checks");
  return (
    <div className="mx-auto max-w-5xl px-8 py-8">
      <PageHeader kicker="Manutenzione" title="La Bottega del Restauro"
        subtitle="Controlli sulla biblioteca e proposte dell'AI. Nulla viene modificato senza il tuo consenso."
        actions={<Segmented value={tab} onChange={setTab} options={[
          { value: "checks", label: "Controlli" }, { value: "relations", label: "Collegamenti" },
          { value: "organize", label: "Catalogazione" }, { value: "explore", label: "Esplora" },
        ]} />} />
      {tab === "checks" && <Checks />}
      {tab === "relations" && <Relations />}
      {tab === "organize" && <Organize />}
      {tab === "explore" && <Explore />}
    </div>
  );
}

function Checks() {
  const { data, error } = useApi(ai.maintenance);
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading />;
  const groups = Object.entries(data.findings).filter(([, v]) => v.length);
  return (
    <div className="space-y-4">
      <p className="text-[12.5px] text-subtle">{data.checked} documenti controllati. {data.note}</p>
      {groups.length === 0 && <Empty icon={<Check className="size-6" />}>Tutto in ordine.</Empty>}
      {groups.map(([k, items]) => (
        <Card key={k} title={<span>{GROUPS[k] ?? k} <span className="text-subtle tnum">({items.length})</span></span>}
          action={k === "memory_candidates" || k === "unprocessed_for_memory" ? <Link to="/memory" className="text-[12.5px] text-accent hover:underline">Apri il registro</Link> : undefined}>
          <div className="max-h-64 divide-y divide-line overflow-y-auto">
            {items.slice(0, 40).map((it, i) => k === "duplicates" ? (
              <div key={i} className="flex flex-wrap items-center gap-2 px-4 py-2 text-[13px]">
                <Link to={docUrl(it.a.id)} className="hover:underline">{it.a.title}</Link><span className="text-subtle">e</span>
                <Link to={docUrl(it.b.id)} className="hover:underline">{it.b.title}</Link><span className="ml-auto text-[12px] text-subtle">{it.why}</span>
              </div>
            ) : (
              <div key={it.id + i} className="flex items-center gap-3 px-4 py-2 text-[13px]">
                {k.endsWith("_candidates") ? <span className="min-w-0 flex-1 truncate">{it.title}</span>
                  : <Link to={docUrl(it.id)} className="min-w-0 flex-1 truncate hover:underline">{it.title}</Link>}
                <span className="truncate text-[12px] text-subtle">{it.why}</span>
              </div>
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}

function Relations() {
  const { data, reload, error } = useApi(ai.relations);
  const run = useApproval();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const act = async (k: string, fn: () => Promise<unknown>) => {
    setBusy(k); setErr(null);
    try { await fn(); await reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-[12.5px] text-subtle">Le proposte nascono confrontando i documenti con l'indice locale: nessun dato esce per trovarle. Per ciascuna puoi chiedere a un modello quale tipo di relazione sia.</p>
        <Button size="sm" disabled={!!busy} onClick={() => act("suggest", async () => { const r = await ai.suggestRelations(); setNote(`${r.created.length} nuove proposte.`); })}>
          {busy === "suggest" ? <Spinner /> : <Sparkles className="size-3.5" />} Cerca collegamenti</Button>
      </div>
      {err && <ErrorBox message={err} />}
      {note && <p className="text-[12.5px] text-info">{note}</p>}
      {data.candidates.length === 0 ? <Empty icon={<Link2 className="size-6" />}>Nessun collegamento in attesa.</Empty> : data.candidates.map((c) => (
        <RelationCard key={c.id} c={c} busy={busy === c.id}
          onReview={() => act(c.id, () => run((approved) => ai.reviewRelation(c.id, approved)))}
          onAccept={(rel) => act(c.id, async () => { await ai.acceptRelation(c.id, rel); dataChanged(); })}
          onReject={() => act(c.id, () => ai.rejectRelation(c.id))} />
      ))}
    </div>
  );
}

function RelationCard({ c, busy, onReview, onAccept, onReject }: { c: Candidate<RelationCandidate>; busy: boolean; onReview: () => void; onAccept: (r: string) => void; onReject: () => void }) {
  const d = c.data;
  const [rel, setRel] = useState(d.relation);
  return (
    <article className="rounded-[6px] border border-line bg-surface">
      <div className="space-y-2.5 p-4">
        <div className="flex flex-wrap items-center gap-2 text-[14.5px]">
          <Link to={docUrl(d.source)} className="font-display text-[18px] hover:underline">{d.source_title}</Link>
          <Select value={rel} onChange={(e) => setRel(e.target.value)} className="h-7 w-auto text-[12.5px]" aria-label="Tipo di relazione">
            {RELATIONS.map((r) => <option key={r} value={r}>{label.rel(r)}</option>)}
          </Select>
          <Link to={docUrl(d.target)} className="font-display text-[18px] hover:underline">{d.target_title}</Link>
          <Badge className="ml-auto">somiglianza {Math.round(d.confidence * 100)}%</Badge>
          {d.reviewed_by && <Badge tone="info">rivisto da {d.reviewed_by}</Badge>}
        </div>
        <p className="text-[13px] text-muted">{d.explanation}</p>
        {d.evidence && (
          <div className="grid gap-2 sm:grid-cols-2">
            {[d.evidence.source_passage, d.evidence.target_passage].map((p, i) => (
              <blockquote key={i} className="font-read line-clamp-5 rounded-[4px] bg-deep/50 px-3 py-2 text-[13px] text-muted">{p.heading && <b className="not-italic">{p.heading}: </b>}{p.text}</blockquote>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2.5">
        <Button size="sm" variant="primary" disabled={busy} onClick={() => onAccept(rel)}><Check className="size-3.5" /> Collega</Button>
        {!d.reviewed_by && <Button size="sm" disabled={busy} onClick={onReview}>Chiedi al modello il tipo</Button>}
        <Button size="sm" variant="ghost" disabled={busy} onClick={onReject}><X className="size-3.5" /> Ignora</Button>
        {busy && <Spinner />}
      </div>
    </article>
  );
}

function Organize() {
  const { data, reload, error } = useApi(ai.organizeList);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const act = async (k: string, fn: () => Promise<unknown>) => {
    setBusy(k); setErr(null);
    try { await fn(); await reload(); dataChanged(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading />;
  if (!data.candidates.length) return <Empty>Nessuna catalogazione proposta. Puoi chiederne una dalla pagina di un documento.</Empty>;
  return (
    <div className="space-y-3">
      {err && <ErrorBox message={err} />}
      {data.candidates.map((c) => {
        const d = c.data;
        return (
          <article key={c.id} className="rounded-[6px] border border-line bg-surface p-4">
            <Link to={docUrl(d.doc_id)} className="font-display text-[19px] hover:underline">{d.title}</Link>
            <table className="mt-2 w-full text-[13px]"><tbody>
              {Object.entries(d.proposal as Record<string, unknown>).map(([k, v]) => (
                <tr key={k} className="border-b border-line last:border-0">
                  <td className="w-24 py-1.5 text-subtle">{k === "type" ? "Tipo" : k === "category" ? "Categoria" : k === "tags" ? "Tag" : "Titolo"}</td>
                  <td className="py-1.5 text-muted line-through decoration-subtle/50">{fmt(d.current[k])}</td>
                  <td className="py-1.5">{fmt(v)}</td>
                </tr>
              ))}
            </tbody></table>
            {d.reason && <p className="mt-2 text-[12.5px] text-subtle">{d.reason}</p>}
            <div className="mt-3 flex gap-2">
              <Button size="sm" variant="primary" disabled={!!busy} onClick={() => act(c.id, () => ai.acceptOrganize(c.id))}>Applica</Button>
              <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => act(c.id, () => ai.rejectOrganize(c.id))}>Ignora</Button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
const fmt = (v: unknown) => Array.isArray(v) ? v.join(", ") || "nessuno" : v ? String(v) : "nessuno";

function Explore() {
  const { data: bridges } = useApi(ai.bridges);
  const { data: ip } = useApi(ai.ideasProjects);
  const { data: topics } = useApi(ai.topics);
  if (!bridges || !ip || !topics) return <Loading />;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card title="Temi che attraversano più aree">
        <div className="divide-y divide-line">
          {bridges.tags.slice(0, 15).map((t) => (
            <Link key={t.tag} to={`/search?tag=${encodeURIComponent(t.tag)}`} className="flex items-center gap-3 px-4 py-2 text-[13px] hover:bg-elevated/40">
              <span className="flex-1">#{t.tag}</span><span className="text-[12px] text-subtle">{t.areas} aree, {t.documents} documenti</span>
            </Link>
          ))}
          {!bridges.tags.length && <p className="px-4 py-3 text-[13px] text-subtle">Nessun tema comune a più aree.</p>}
        </div>
      </Card>
      <Card title="Argomenti comuni a più progetti">
        <div className="divide-y divide-line">
          {topics.topics.slice(0, 15).map((t) => (
            <div key={t.tag} className="px-4 py-2 text-[13px]">#{t.tag}: <span className="text-muted">{t.projects.map((p) => p.title).join(", ")}</span></div>
          ))}
          {!topics.topics.length && <p className="px-4 py-3 text-[13px] text-subtle">Nessun argomento condiviso tra progetti.</p>}
        </div>
      </Card>
      <Card title="Idee già collegate a progetti" className="md:col-span-2">
        <div className="divide-y divide-line">
          {ip.pairs.slice(0, 15).map((p: any, i: number) => (
            <div key={i} className="flex flex-wrap items-center gap-2 px-4 py-2 text-[13px]">
              <Link to={docUrl(p.idea.id)} className="hover:underline">{p.idea.title}</Link><span className="text-subtle">{label.rel(p.rel)}</span>
              <Link to={docUrl(p.project.id)} className="hover:underline">{p.project.title}</Link>
            </div>
          ))}
          {!ip.pairs.length && <p className="px-4 py-3 text-[13px] text-subtle">Nessuna idea è ancora collegata a un progetto.</p>}
        </div>
      </Card>
    </div>
  );
}
