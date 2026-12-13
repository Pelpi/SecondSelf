import { Fragment, lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Box, List, MessageCircle, Sprout } from "lucide-react";
import { docUrl } from "../lib/api";
import { residents, type Plant } from "../lib/residents";
import { hasWebGL, useDark } from "../lib/webgl";
import { useApi } from "../lib/useApi";
import { cn, formatDate, formatStamp } from "../lib/utils";
import { Badge, Card, Empty, ErrorBox, Loading, PageHeader, Segmented } from "../components/ui";

const ACTION: Record<string, string> = { create: "creato", update: "modificato", relate: "collegato", move: "spostato", archive: "archiviato", delete: "eliminato" };
const Garden3D = lazy(() => import("../three/Garden3D"));
const STAGE_TONE: Record<string, "ok" | "accent" | "warn" | "neutral" | "info"> = {
  seed: "neutral", sprout: "info", plant: "ok", tree: "ok", branches: "accent", dormant: "warn", dry: "warn",
};

export function GardenPage() {
  const { data, error } = useApi(residents.garden);
  const [params, setParams] = useSearchParams();
  const webgl = useMemo(() => hasWebGL(), []);
  const [view, setView] = useState<"3d" | "list">(() => (webgl && localStorage.getItem("ss-garden-view") !== "list" ? "3d" : "list"));
  useEffect(() => { localStorage.setItem("ss-garden-view", view); }, [view]);
  const dark = useDark();
  const selected = params.get("p");
  const pick = (id: string) => setParams({ p: id }, { replace: true });
  return (
    <div className="mx-auto max-w-7xl px-8 py-8">
      <PageHeader kicker="Il Giardino della Conoscenza" title="Come crescono le tue aree"
        subtitle="Ogni area (una categoria dentro un edificio) è una pianta. Lo stadio dipende da criteri espliciti e verificabili, non solo dal numero di documenti."
        actions={webgl ? <Segmented value={view} onChange={setView} options={[{ value: "3d", label: <span className="flex items-center gap-1"><Box className="size-3.5" /> Giardino</span> }, { value: "list", label: <span className="flex items-center gap-1"><List className="size-3.5" /> Elenco</span> }]} /> : undefined} />
      {error && <ErrorBox message={error} />}
      {!data && !error && <Loading />}
      {data && data.plants.length === 0 && <Empty icon={<Sprout className="size-6" />}>Il giardino è ancora vuoto: crescerà con i tuoi documenti.</Empty>}
      {data && data.plants.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div>
            {view === "3d" && webgl ? (
              <div className="h-[560px] overflow-hidden rounded-[6px] border border-line">
                <Suspense fallback={<Loading label="Il giardino si apre…" />}>
                  <Garden3D plants={data.plants} selected={selected} onPick={pick} dark={dark} />
                </Suspense>
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {data.plants.map((p) => <PlantRow key={p.id} p={p} active={p.id === selected} onPick={() => pick(p.id)} />)}
              </div>
            )}
            <details className="mt-4 rounded-[6px] border border-line bg-surface px-4 py-3 text-[13px]">
              <summary className="cursor-pointer font-medium">Come viene deciso lo stadio</summary>
              <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[8rem_1fr]">
                {Object.entries(data.criteria).map(([k, v]) => <Fragment key={k}><dt className="font-medium">{data.stage_labels[k]}</dt><dd className="text-muted">{v}</dd></Fragment>)}
              </dl>
            </details>
          </div>
          <aside>{selected ? <PlantPanel id={selected} /> : <Empty>Scegli una pianta per vedere l'area, i documenti e la storia.</Empty>}</aside>
        </div>
      )}
    </div>
  );
}

function PlantRow({ p, active, onPick }: { p: Plant; active: boolean; onPick: () => void }) {
  return (
    <button onClick={onPick} className={cn("cursor-pointer rounded-[6px] border bg-surface px-4 py-3 text-left transition-colors", active ? "border-accent" : "border-line hover:border-line-strong")}>
      <span className="flex items-center gap-2"><span className="font-display text-[18px]">{p.name}</span><Badge tone={STAGE_TONE[p.stage]}>{p.stage_label}</Badge></span>
      <span className="block text-[12px] text-subtle">{p.tower_name} · {p.metrics.documents} documenti · {p.metrics.linked} collegati</span>
    </button>
  );
}

function PlantPanel({ id }: { id: string }) {
  const { data, error } = useApi(() => residents.plant(id), [id]);
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Loading />;
  const m = data.metrics;
  const max = Math.max(1, ...data.history.map(([, n]) => n));
  return (
    <Card title={data.name}>
      <div className="space-y-4 px-4 py-3 text-[13px]">
        <p className="flex flex-wrap items-center gap-2"><Badge tone={STAGE_TONE[data.stage]}>{data.stage_label}</Badge>
          {data.stage !== data.growth && <span className="text-subtle">crescita: {data.growth_label}</span>}
          <span className="text-subtle">{data.tower_name}</span></p>
        <ul className="list-disc space-y-0.5 pl-5 text-muted">{data.criteria.map((c) => <li key={c}>{c}</li>)}</ul>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px]">
          <dt className="text-subtle">Documenti</dt><dd>{m.documents}</dd>
          <dt className="text-subtle">Con collegamenti</dt><dd>{m.linked}</dd>
          <dt className="text-subtle">Aree collegate</dt><dd>{m.other_areas}</dd>
          <dt className="text-subtle">Confermati o estratti</dt><dd>{m.confirmed}</dd>
          <dt className="text-subtle">Parole</dt><dd>{m.words}</dd>
          <dt className="text-subtle">Ultima modifica</dt><dd>{m.days_since_update === null ? "—" : `${m.days_since_update} giorni fa`}</dd>
        </dl>
        {data.history.length > 0 && (
          <div>
            <p className="text-[12px] text-subtle">Documenti creati per mese</p>
            <div className="mt-1 flex h-14 items-end gap-1" role="img" aria-label="Documenti creati per mese">
              {data.history.map(([mon, n]) => <div key={mon} title={`${mon}: ${n}`} className="flex-1 rounded-t-[2px] bg-accent/60" style={{ height: `${(n / max) * 100}%` }} />)}
            </div>
            <p className="mt-0.5 flex justify-between text-[10.5px] text-subtle"><span>{data.history[0][0]}</span><span>{data.history.at(-1)![0]}</span></p>
          </div>
        )}
        <div>
          <p className="text-[12px] text-subtle">Documenti</p>
          <ul className="mt-1 max-h-56 divide-y divide-line overflow-y-auto">
            {data.documents.map((d) => <li key={d.id} className="flex items-center gap-2 py-1.5"><Link to={docUrl(d.id)} className="min-w-0 flex-1 truncate hover:underline">{d.title}</Link><span className="text-[11px] text-subtle">{formatDate(d.updated)}</span></li>)}
          </ul>
        </div>
        {data.events.length > 0 && (
          <div>
            <p className="text-[12px] text-subtle">Storia recente</p>
            <ul className="mt-1 space-y-0.5 text-[12px] text-muted">{data.events.slice(0, 8).map((e, i) => <li key={i}>{formatStamp(e.at)} · {ACTION[e.action] ?? e.reason ?? e.action} · {e.title}</li>)}</ul>
          </div>
        )}
        <Link to={`/assistant?q=${encodeURIComponent(`Che cosa contiene l'area «${data.name}» di ${data.tower_name}, e cosa manca?`)}`}
          className="inline-flex items-center gap-1.5 text-accent hover:underline"><MessageCircle className="size-3.5" /> Chiedi a Callimaco di quest'area</Link>
      </div>
    </Card>
  );
}
