// One of the four towers: a logical view over the knowledge base. Every number and list below
// comes from /api/towers/{key}; nothing is moved when a document "belongs" to a tower.
import { useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { DoorOpen, FolderOpen, Library, LockKeyhole, MessageCircleQuestion, Upload } from "lucide-react";
import { api, type DocSummary, type TowerKey } from "../lib/api";
import { filesFromDrop, handOff, hasFiles, type DroppedFile } from "../lib/drop";
import { label } from "../lib/i18n";
import { useCrumbs } from "../lib/shell";
import { ORIGIN_LABEL, towerByKey } from "../lib/towers";
import { useCastle } from "../lib/castle";
import { useApi } from "../lib/useApi";
import { cn } from "../lib/utils";
import { Button, DocRow, Empty, ErrorBox, Loading, PageHeader } from "../components/ui";

export function TowerPage() {
  const { key = "" } = useParams();
  const castle = useCastle();             // buildings made in the Workshop are known once the castle is loaded
  const tower = towerByKey(key);
  const nav = useNavigate();
  const { data, error } = useApi(() => api.tower(key, 10), [key]);
  const [over, setOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  useCrumbs(tower ? [{ label: tower.name }] : null, [key]);
  if (!tower) return castle ? <Navigate to="/" replace /> : <Loading />;

  const sendToChamber = (files: DroppedFile[]) => {
    if (!files.length) return;
    handOff(files, tower.key as TowerKey);
    nav("/import");
  };
  const fromInput = (list: FileList | null) => sendToChamber(Array.from(list ?? []).map((f) => Object.assign(f, { relPath: f.webkitRelativePath || f.name })));
  const lib = (q: string) => `/library?tower=${tower.key}${q}`;
  const Icon = tower.icon;

  return (
    <div className="relative mx-auto max-w-[1100px] px-6 py-10 md:px-10"
      onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setOver(false); }}
      onDrop={async (e) => { if (!hasFiles(e)) return; e.preventDefault(); setOver(false); sendToChamber(await filesFromDrop(e.dataTransfer)); }}>
      <PageHeader kicker={tower.system === false ? `${tower.type ?? "Edificio"}, vista elenco` : "Le quattro torri, vista elenco"} hue={tower.hue}
        title={<span className="flex items-center gap-4"><span className="flex size-12 items-center justify-center rounded-full border-2" style={{ borderColor: tower.hue, color: tower.hue }}><Icon className="size-6" /></span>{tower.name}</span>}
        subtitle={tower.holds}
        actions={<>
          <Button variant="primary" onClick={() => nav(`/castle/${encodeURIComponent(tower.key)}`)}><DoorOpen className="size-3.5" /> Entra: piani e stanze</Button>
          <Button onClick={() => nav(`/assistant?tower=${tower.key}`)}><MessageCircleQuestion className="size-3.5" /> Chiedi a Callimaco in questa torre</Button>
          <Button onClick={() => fileInput.current?.click()}><Upload className="size-3.5" /> Importa qui</Button>
          <Button onClick={() => folderInput.current?.click()}><FolderOpen className="size-3.5" /> Importa una cartella</Button>
          <Link to={lib("")}><Button><Library className="size-3.5" /> Apri nell'archivio</Button></Link>
        </>} />
      <input ref={fileInput} type="file" multiple hidden onChange={(e) => { fromInput(e.target.files); e.target.value = ""; }} />
      <input ref={folderInput} type="file" multiple hidden onChange={(e) => { fromInput(e.target.files); e.target.value = ""; }}
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)} />

      {tower.private && (
        <div className="mb-8 flex gap-3 rounded-[6px] border px-4 py-3 text-[13px] leading-relaxed" style={{ borderColor: tower.hue }}>
          <LockKeyhole className="mt-0.5 size-4 shrink-0" style={{ color: tower.hue }} />
          <p className="text-muted">Questa torre custodisce materiale personale. Finché la protezione è attiva (in <Link className="underline" to="/ai">Impostazioni AI</Link>),
            i suoi documenti non vengono mai inviati a provider esterni: Callimaco li usa solo con un modello locale.</p>
        </div>
      )}

      {error && <ErrorBox message={error} />}
      {!data && !error && <Loading label="Sto salendo le scale della torre…" />}
      {data && (
        <>
          <div className="mb-10 flex flex-wrap items-baseline gap-x-10 gap-y-3">
            <p><span className="font-display text-[44px] leading-none" style={{ color: tower.hue, fontVariantNumeric: "lining-nums tabular-nums" }}>{data.total}</span> <span className="text-[13px] text-muted">documenti in questa torre</span></p>
            {data.origins.length > 0 && (
              <p className="text-[12.5px] text-subtle">Assegnati: {data.origins.map((o) => `${o.n} ${ORIGIN_LABEL[o.key]}`).join(", ")}.
                {" "}Puoi spostare un documento in un'altra torre dalla sua scheda.</p>
            )}
          </div>

          {data.total === 0 ? (
            <Empty icon={<Icon className="size-6" />} action={<Button onClick={() => fileInput.current?.click()}><Upload className="size-3.5" /> Importa i primi file</Button>}>
              La torre è vuota. Trascina qui file o cartelle, oppure importali: la Camera d'Ingresso li proporrà per questa torre.
            </Empty>
          ) : (
            <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_300px]">
              <div className="space-y-10">
                <DocList title="Aggiunti o modificati di recente" docs={data.recent} more={lib("&sort=updated")} />
                {data.projects.length > 0 && <DocList title="Progetti" docs={data.projects} more={lib("&type=project")} />}
                {data.favorites.length > 0 && <DocList title="Preferiti" docs={data.favorites} more={lib("&view=favorites")} />}
              </div>
              <aside className="space-y-8">
                <Facets title="Tipi" items={data.facets.types} to={(k) => lib(`&type=${encodeURIComponent(k)}`)} fmt={label.type} hue={tower.hue} />
                <Facets title="Categorie" items={data.facets.categories} to={(k) => lib(`&category=${encodeURIComponent(k)}`)} hue={tower.hue} />
                <Facets title="Tag" items={data.facets.tags.slice(0, 24)} to={(k) => lib(`&tag=${encodeURIComponent(k)}`)} fmt={(k) => `#${k}`} hue={tower.hue} />
              </aside>
            </div>
          )}
        </>
      )}

      {over && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-bg/70 backdrop-blur-[2px]">
          <p className="rounded-[8px] border-2 border-dashed px-8 py-6 font-display text-[26px]" style={{ borderColor: tower.hue, color: tower.hue }}>
            Rilascia per portare i file nella {tower.name}
          </p>
        </div>
      )}
    </div>
  );
}

function DocList({ title, docs, more }: { title: string; docs: DocSummary[]; more: string }) {
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="font-display text-[24px]">{title}</h2>
        <Link to={more} className="text-[12.5px] text-subtle hover:text-fg">Vedi tutti</Link>
      </div>
      <div className="rounded-[6px] border border-line bg-surface">{docs.map((d) => <DocRow key={d.id} doc={d} />)}</div>
    </section>
  );
}

function Facets({ title, items, to, fmt = (k) => k, hue }: { title: string; items: { key: string | null; n: number }[]; to: (k: string) => string; fmt?: (k: string) => string; hue: string }) {
  const list = items.filter((i): i is { key: string; n: number } => !!i.key);
  if (!list.length) return null;
  return (
    <section>
      <h3 className="mb-2 text-[13px] font-medium text-muted">{title}</h3>
      <div className="flex flex-wrap gap-1.5">
        {list.map((i) => (
          <Link key={i.key} to={to(i.key)} className={cn("inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-[12px] transition-colors hover:border-line-strong")}>
            {fmt(i.key)}<span className="tnum text-[11px]" style={{ color: hue }}>{i.n}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
