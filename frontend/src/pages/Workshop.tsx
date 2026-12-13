// THE ARCHITECT'S WORKSHOP: build, edit, recolour, move, archive and restore the buildings of the
// castle (castle.json in the vault, with a history of every version). The four original towers are
// protected: they can be renamed, recoloured and re-roomed, never archived or moved. Archiving or
// removing a building never touches a document: its documents return to the tower their category,
// section or words suggest. Callimaco can propose the rooms of a building; nothing is built or
// changed until you press the button that says so.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Archive, Bot, DoorOpen, Hammer, Lightbulb, Lock, LocateFixed, Pencil, Plus,
  RotateCcw, Trash, X,
} from "lucide-react";
import { api } from "../lib/api";
import {
  castleApi, castleChanged, useCastle, type BuildingType, type RoomDef, type RoomKind, type RoomProposal, type Rules,
  type StructureSummary, type Suggestion,
} from "../lib/castle";
import { useApproval } from "../components/Approval";
import { useCrumbs } from "../lib/shell";
import { useToast } from "../lib/toast";
import { BUILDING_ICONS } from "../lib/towers";
import { useApi } from "../lib/useApi";
import { cn } from "../lib/utils";
import { Badge, Button, ConfirmDialog, Empty, Field, Input, Loading, PageHeader, Select, Spinner, TagEditor, Textarea } from "../components/ui";

type RoomDraft = Omit<RoomDef, "id" | "shelves" | "rules"> & { id?: string; shelves?: RoomDef["shelves"]; rules: Rules; key: number };
interface Draft {
  slug?: string; is_system?: boolean; name: string; description: string; building_type: BuildingType;
  architecture_style: string; size: string; primary_color: string; secondary_color: string; accent_color: string;
  icon: string; private: boolean; ai_assign: boolean; rules: Rules; rooms: RoomDraft[];
}
const EMPTY_RULES: Rules = { categories: [], tags: [], types: [], keywords: [] };
let keySeq = 1;
const room = (p: Partial<RoomDraft> = {}): RoomDraft => ({
  name: "", floor: 0, kind: "hall", description: "", fallback: false, rules: { ...EMPTY_RULES }, ...p, key: keySeq++,
});
const fresh = (): Draft => ({
  name: "", description: "", building_type: "house", architecture_style: "square", size: "medium",
  primary_color: "#e9dcc6", secondary_color: "#d9774a", accent_color: "#6f8fb8", icon: "star", private: false, ai_assign: true,
  rules: { ...EMPTY_RULES }, rooms: [room({ name: "Sala principale", kind: "library", fallback: true })],
});
const fromStructure = (s: StructureSummary): Draft => ({
  slug: s.slug, is_system: s.is_system, name: s.name, description: s.description, building_type: s.building_type,
  architecture_style: s.architecture_style, size: s.size, primary_color: s.primary_color, secondary_color: s.secondary_color,
  accent_color: s.accent_color, icon: s.icon, private: s.private, ai_assign: s.ai_assign,
  rules: { ...EMPTY_RULES, ...s.rules }, rooms: s.rooms.map((r) => ({ ...r, rules: { ...EMPTY_RULES, ...r.rules }, key: keySeq++ })),
});
const STYLE_LABEL: Record<string, string> = { round: "rotonda", square: "quadrata, merlata", octagonal: "ottagonale", slender: "slanciata, con guglia" };
const SIZE_LABEL: Record<string, string> = { small: "piccola", medium: "media", large: "grande" };
const errMsg = (e: unknown) => e instanceof Error ? e.message : String(e);

export function WorkshopPage() {
  const castle = useCastle();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<StructureSummary | null>(null);
  const { data: suggestions, reload: reloadSuggestions } = useApi(castleApi.suggestions);
  useCrumbs([{ label: "Il Laboratorio dell'Architetto" }], []);

  // ?new=1 opens a new building, ?edit=slug opens one to edit
  useEffect(() => {
    if (!castle) return;
    const edit = params.get("edit");
    if (params.get("new")) setDraft(fresh());
    else if (edit) { const s = castle.structures.find((x) => x.slug === edit); if (s) setDraft(fromStructure(s)); }
  }, [castle, params]);

  if (!castle) return <Loading label="Srotolo le pergamene dell'architetto…" />;
  const active = castle.structures.filter((s) => s.archive_status === "active");
  const archived = castle.structures.filter((s) => s.archive_status === "archived");

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); await castleChanged(); reloadSuggestions(); toast({ tone: "ok", text: done }); return true; }
    catch (e) { toast({ tone: "error", text: errMsg(e) }); return false; }
    finally { setBusy(false); }
  };
  const open = (d: Draft | null) => {
    setDraft(d);
    const p = new URLSearchParams();
    if (d?.slug) p.set("edit", d.slug); else if (d) p.set("new", "1");
    setParams(p, { replace: true });
    if (d) window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const selected = draft?.slug ? castle.structures.find((s) => s.slug === draft.slug) : undefined;

  const applySuggestion = (sg: Suggestion) => {
    if (sg.kind === "new_structure") {
      open({ ...fresh(), name: sg.proposal?.name ?? "", building_type: "house",
        rules: { ...EMPTY_RULES, categories: sg.proposal?.categories ?? [] } });
      return;
    }
    const s = castle.structures.find((x) => x.slug === sg.structure);
    if (!s) return;
    const d = fromStructure(s);
    if (sg.proposal?.rooms?.length) {
      const floor = s.rooms.find((r) => r.id === sg.room)?.floor ?? 0;
      d.rooms.push(...sg.proposal.rooms.map((r) => room({ name: r.name, floor, kind: "study", rules: { ...EMPTY_RULES, keywords: r.keywords } })));
    }
    open(d);
    toast({ tone: "ok", text: "Proposta caricata nel modulo: controlla e salva se ti convince." });
  };

  return (
    <div className="mx-auto max-w-[1280px] px-6 py-10 md:px-10">
      <PageHeader kicker="The Architect's Workshop" title="Il Laboratorio dell'Architetto"
        subtitle="Costruisci nuovi edifici intorno al castello, dai loro piani, stanze e regole, spostali o archiviali. I documenti non vengono mai spostati né cancellati: cambia solo dove li vedi."
        actions={<Button variant="primary" onClick={() => open(fresh())}><Plus className="size-3.5" /> Costruisci una nuova struttura</Button>} />

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        {/* ---------- the buildings ---------- */}
        <div className="space-y-8">
          <section>
            <h2 className="font-display mb-2 text-[24px]">Gli edifici</h2>
            <ul className="divide-y divide-line rounded-[8px] border border-line">
              {active.map((s) => <BuildingRow key={s.slug} s={s} on={draft?.slug === s.slug} onEdit={() => open(fromStructure(s))} />)}
            </ul>
            <p className="mt-2 text-[12px] text-subtle">Le quattro torri originarie sono protette: puoi rinominarle, ricolorarle e cambiarne le stanze, non archiviarle.</p>
          </section>
          <section>
            <h2 className="font-display mb-2 text-[22px]">La mappa</h2>
            <MiniMap structures={active} selected={selected} busy={busy}
              onPick={(x, z) => selected && !selected.is_system && act(() => castleApi.move(selected.slug, { x, z }), `${selected.name} spostato`)} />
            <p className="mt-2 text-[12px] text-subtle">{selected && !selected.is_system ? "Clicca sulla mappa per spostare l'edificio selezionato: deve restare sull'isola, lontano dal fiume, dalla strada e dagli altri edifici." : "Seleziona un edificio costruito da te per spostarlo."}</p>
          </section>
          {archived.length > 0 && (
            <section>
              <h2 className="font-display mb-2 text-[22px]">Edifici archiviati</h2>
              <ul className="divide-y divide-line rounded-[8px] border border-line">
                {archived.map((s) => (
                  <li key={s.slug} className="flex items-center gap-2 px-3 py-2 text-[13px]">
                    <span className="min-w-0 flex-1 truncate text-muted">{s.name} <span className="text-subtle">({s.type_label})</span></span>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => castleApi.restore(s.slug), `${s.name} ripristinato`)}><RotateCcw className="size-3.5" /> Ripristina</Button>
                    <Button size="icon" variant="ghost" disabled={busy} onClick={() => setConfirm(s)} title="Elimina definitivamente l'edificio (i documenti restano)" aria-label={`Elimina ${s.name}`}><Trash className="size-3.5" /></Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <h2 className="font-display mb-2 flex items-center gap-2 text-[22px]"><Lightbulb className="size-4 text-accent" /> Suggerimenti</h2>
            {suggestions?.length ? (
              <ul className="space-y-2">
                {suggestions.map((sg, i) => (
                  <li key={i} className="rounded-[8px] border border-line p-3 text-[13px]">
                    <div className="font-medium">{sg.title}</div>
                    <p className="mt-0.5 text-subtle">{sg.detail}</p>
                    {sg.kind !== "merge"
                      ? <Button size="sm" className="mt-2" onClick={() => applySuggestion(sg)}>Prepara la proposta</Button>
                      : sg.structure && <Button size="sm" className="mt-2" variant="ghost" onClick={() => { const s = castle.structures.find((x) => x.slug === sg.structure); if (s) open(fromStructure(s)); }}>Apri l'edificio</Button>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-[12.5px] text-subtle">Nessun suggerimento: le stanze sono equilibrate. Le proposte compaiono quando una stanza si riempie troppo o una categoria cresce fuori da ogni edificio.</p>}
          </section>
        </div>

        {/* ---------- the editor ---------- */}
        <div>
          {draft ? (
            <Editor key={draft.slug ?? "new"} draft={draft} setDraft={setDraft} castle={castle} busy={busy} selected={selected}
              onCancel={() => open(null)}
              onSave={async (d) => {
                const body = toInput(d);
                if (d.slug) {
                  await act(() => castleApi.update(d.slug!, body), `${d.name} aggiornato`);
                } else {
                  setBusy(true);
                  try {
                    const s = await castleApi.create(body);
                    await castleChanged(); reloadSuggestions();
                    toast({ tone: "ok", text: `${s.name} è stato costruito` });
                    open(null);
                    nav(`/castle/${encodeURIComponent(s.slug)}`);
                  } catch (e) { toast({ tone: "error", text: errMsg(e) }); } finally { setBusy(false); }
                }
              }}
              onArchive={(s) => act(() => castleApi.archive(s.slug), `${s.name} archiviato: i suoi documenti tornano alle torri`).then((ok) => ok && open(null))}
              onMove={(s, dx, dz) => act(() => castleApi.move(s.slug, { x: s.position.x + dx, z: s.position.z + dz }), `${s.name} spostato`)}
              onAutoMove={(s) => act(() => castleApi.move(s.slug, { auto: true }), `${s.name} ricollocato`)} />
          ) : (
            <div className="rounded-[10px] border border-dashed border-line-strong p-10">
              <Empty icon={<Hammer className="size-5" />} action={<Button variant="primary" onClick={() => open(fresh())}><Plus className="size-3.5" /> Costruisci una nuova struttura</Button>}>
                Scegli un edificio a sinistra per modificarlo, oppure costruiscine uno nuovo: una casa per un hobby, una biblioteca per una materia, un laboratorio per un progetto.
              </Empty>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog open={!!confirm} title="Eliminare l'edificio?" danger confirmLabel="Elimina l'edificio"
        message={<>«{confirm?.name}» verrà tolto dal castello. <b>Nessun documento viene cancellato</b>: tornano nelle torri suggerite da categoria, sezione e parole. Una copia della configurazione resta nella cronologia del castello.</>}
        onConfirm={async () => { if (confirm) await act(() => castleApi.remove(confirm.slug), `${confirm.name} eliminato (documenti intatti)`); setConfirm(null); }}
        onClose={() => setConfirm(null)} />
    </div>
  );
}

function toInput(d: Draft) {
  return {
    name: d.name.trim(), description: d.description, building_type: d.is_system ? undefined : d.building_type,
    architecture_style: d.architecture_style, size: d.size, primary_color: d.primary_color, secondary_color: d.secondary_color,
    accent_color: d.accent_color, icon: d.icon, private: d.is_system ? undefined : d.private, ai_assign: d.ai_assign, rules: d.rules,
    rooms: d.rooms.filter((r) => r.name.trim()).map(({ key: _k, ...r }) => ({ ...r, name: r.name.trim() })),
  };
}

function BuildingRow({ s, on, onEdit }: { s: StructureSummary; on: boolean; onEdit: () => void }) {
  const Icon = BUILDING_ICONS[s.icon] ?? Hammer;
  return (
    <li className={cn("flex items-center gap-3 px-3 py-2.5", on && "bg-elevated/60")}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-[6px] border border-line" style={{ background: s.primary_color }}>
        <Icon className="size-4" style={{ color: s.accent_color }} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-medium">{s.name}</div>
        <div className="truncate text-[11.5px] text-subtle">{s.type_label}, {s.floors} {s.floors === 1 ? "piano" : "piani"}, {s.rooms.length} {s.rooms.length === 1 ? "stanza" : "stanze"}, {s.count} doc.{s.is_system ? ", protetta" : ""}</div>
      </div>
      {s.private && <Lock className="size-3.5 text-subtle" aria-label="privato" />}
      <Link to={`/castle/${encodeURIComponent(s.slug)}`} className="rounded p-1.5 text-subtle hover:bg-elevated hover:text-fg" title={`Entra in ${s.name}`} aria-label={`Entra in ${s.name}`}><DoorOpen className="size-3.5" /></Link>
      <button onClick={onEdit} className="rounded p-1.5 text-subtle hover:bg-elevated hover:text-fg cursor-pointer" title={`Modifica ${s.name}`} aria-label={`Modifica ${s.name}`}><Pencil className="size-3.5" /></button>
    </li>
  );
}

/** Top view of the island: the castle, the river, the buildings. Click to place the selected building. */
function MiniMap({ structures, selected, busy, onPick }: { structures: StructureSummary[]; selected?: StructureSummary; busy: boolean; onPick: (x: number, z: number) => void }) {
  const RIVER: [number, number][] = [[-26, 5], [-16, 8.5], [-8, 11.5], [0, 12], [7, 10.5], [14, 12.5], [22, 17], [30, 19]];
  const canMove = !!selected && !selected.is_system && !busy;
  return (
    <svg viewBox="-25 -25 50 50" className={cn("w-full max-w-[22rem] rounded-[8px] border border-line bg-surface", canMove && "cursor-crosshair")}
      role="img" aria-label="Mappa dell'isola e degli edifici"
      onClick={(e) => {
        if (!canMove) return;
        const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * 50 - 25, z = ((e.clientY - r.top) / r.height) * 50 - 25;
        onPick(Math.round(x * 4) / 4, Math.round(z * 4) / 4);
      }}>
      <defs><clipPath id="isl"><circle r={23} /></clipPath></defs>
      <circle r={24} fill="var(--c-sage)" opacity={0.35} />
      <g clipPath="url(#isl)"><polyline points={RIVER.map(([x, z]) => `${x},${z}`).join(" ")} fill="none" stroke="var(--c-water)" strokeWidth={2.6} strokeLinecap="round" /></g>
      <circle r={7} fill="var(--c-stone)" opacity={0.55} />
      <rect x={-0.8} y={4} width={1.6} height={10} fill="var(--c-stone)" opacity={0.5} />
      <rect x={-3.7} y={-3.7} width={7.4} height={7.4} fill="none" stroke="var(--border-strong)" strokeWidth={0.4} />
      {structures.map((s) => {
        const on = s.slug === selected?.slug;
        return (
          <g key={s.slug} transform={`translate(${s.position.x} ${s.position.z})`}>
            <circle r={s.is_system ? 1.2 : 1.1} fill={s.primary_color} stroke={on ? "var(--accent)" : s.accent_color} strokeWidth={on ? 0.6 : 0.3} />
            {on && <circle r={2.2} fill="none" stroke="var(--accent)" strokeWidth={0.25} strokeDasharray="0.6 0.4" />}
            <title>{s.name}</title>
          </g>
        );
      })}
      <text x={0} y={-23.6} fontSize={1.7} textAnchor="middle" fill="var(--muted)" dominantBaseline="hanging">nord</text>
      <text x={0} y={22.8} fontSize={1.5} textAnchor="middle" fill="var(--muted)">il fiume e il ponte, a sud</text>
    </svg>
  );
}

function Editor({ draft: d, setDraft, castle, busy, selected, onCancel, onSave, onArchive, onMove, onAutoMove }: {
  draft: Draft; setDraft: (d: Draft) => void; castle: NonNullable<ReturnType<typeof useCastle>>; busy: boolean; selected?: StructureSummary;
  onCancel: () => void; onSave: (d: Draft) => void; onArchive: (s: StructureSummary) => void;
  onMove: (s: StructureSummary, dx: number, dz: number) => void; onAutoMove: (s: StructureSummary) => void;
}) {
  const run = useApproval();
  const toast = useToast();
  const { data: cats } = useApi(api.categories);
  const { data: tags } = useApi(api.tags);
  const { data: meta } = useApi(api.meta);
  const [proposal, setProposal] = useState<RoomProposal | null>(null);
  const [thinking, setThinking] = useState(false);
  const set = (p: Partial<Draft>) => setDraft({ ...d, ...p });
  const setRoom = (k: number, p: Partial<RoomDraft>) => set({ rooms: d.rooms.map((r) => r.key === k ? { ...r, ...p } : p.fallback ? { ...r, fallback: false } : r) });
  const floors = useMemo(() => Math.max(1, ...d.rooms.map((r) => r.floor + 1)), [d.rooms]);
  const catNames = (cats ?? []).map((c) => c.category);
  const tagNames = (tags ?? []).map((t) => t.tag);
  const kinds = Object.entries(castle.room_kinds) as [RoomKind, string][];
  const isTower = d.is_system || d.building_type === "tower";

  const organize = async () => {
    if (!d.name.trim()) { toast({ tone: "error", text: "Dai prima un nome all'edificio: Callimaco parte da lì." }); return; }
    setThinking(true);
    try {
      const res = await run((approved) => castleApi.organize(d.name.trim(), d.description, d.building_type, approved));
      if (res) setProposal(res);
    } catch (e) { toast({ tone: "error", text: errMsg(e) }); }
    finally { setThinking(false); }
  };
  const accept = (p: RoomProposal) => {
    set({
      rooms: p.rooms.map((r, i) => room({ name: r.name, floor: r.floor, kind: r.kind, description: r.description, fallback: i === 0,
        rules: { ...EMPTY_RULES, ...r.rules } })),
      rules: { ...d.rules, categories: [...new Set([...d.rules.categories, ...p.categories])], tags: [...new Set([...d.rules.tags, ...p.tags])] },
    });
    setProposal(null);
    toast({ tone: "ok", text: "Proposta inserita nel modulo: puoi ancora modificarla prima di salvare." });
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(d); }} className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <h2 className="font-display text-[32px] leading-none">{d.slug ? `Modifica: ${d.name || "senza nome"}` : "Una nuova struttura"}</h2>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onCancel}><X className="size-3.5" /> Chiudi</Button>
          <Button type="submit" variant="primary" disabled={busy || !d.name.trim()}>{busy ? <Spinner /> : <Hammer className="size-3.5" />} {d.slug ? "Salva le modifiche" : "Costruisci"}</Button>
        </div>
      </div>

      <Section title="L'edificio">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Nome"><Input value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="Es. Casa della Musica" maxLength={80} required /></Field>
          <Field label="Tipologia">
            <Select className="w-full" value={d.building_type} disabled={d.is_system} onChange={(e) => {
              const t = e.target.value as BuildingType;
              set({ building_type: t, architecture_style: t === "tower" ? "round" : "square" });
            }}>
              {Object.entries(castle.types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Descrizione" className="md:col-span-2"><Textarea rows={2} value={d.description} onChange={(e) => set({ description: e.target.value })} maxLength={500}
            placeholder="Cosa custodisce: lo legge anche Callimaco per proporre le stanze." /></Field>
          {isTower && (
            <Field label="Architettura">
              <Select className="w-full" value={d.architecture_style} onChange={(e) => set({ architecture_style: e.target.value })}>
                {castle.styles.map((s) => <option key={s} value={s}>{STYLE_LABEL[s] ?? s}</option>)}
              </Select>
            </Field>
          )}
          {!d.is_system && (
            <Field label="Dimensione">
              <Select className="w-full" value={d.size} onChange={(e) => set({ size: e.target.value })}>
                {castle.sizes.map((s) => <option key={s} value={s}>{SIZE_LABEL[s] ?? s}</option>)}
              </Select>
            </Field>
          )}
        </div>
        <div className="mt-4 flex flex-wrap gap-6">
          {([["primary_color", "Muri"], ["secondary_color", "Tetto"], ["accent_color", "Dettagli e stendardi"]] as const).map(([k, l]) => (
            <label key={k} className="flex items-center gap-2 text-[13px]">
              <input type="color" value={d[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<Draft>)} className="size-8 cursor-pointer rounded border border-line bg-transparent" />
              {l}
            </label>
          ))}
        </div>
        <div className="mt-4">
          <div className="mb-1.5 text-[12px] text-subtle">Emblema</div>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Emblema">
            {castle.icons.map((i) => {
              const I = BUILDING_ICONS[i] ?? Hammer;
              return (
                <button key={i} type="button" role="radio" aria-checked={d.icon === i} aria-label={i} onClick={() => set({ icon: i })}
                  className={cn("flex size-9 items-center justify-center rounded-[6px] border cursor-pointer transition-colors", d.icon === i ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong")}>
                  <I className="size-4" style={{ color: d.accent_color }} />
                </button>
              );
            })}
          </div>
        </div>
        <div className="mt-4 space-y-2 text-[13px]">
          {!d.is_system && (
            <label className="flex items-start gap-2"><input type="checkbox" checked={d.private} onChange={(e) => set({ private: e.target.checked })} className="mt-0.5" />
              <span>Edificio privato: il suo contenuto non viene mai inviato a servizi AI esterni, come la Torre Personale.</span></label>
          )}
          <label className="flex items-start gap-2"><input type="checkbox" checked={d.ai_assign} onChange={(e) => set({ ai_assign: e.target.checked })} className="mt-0.5" />
            <span>Proponi questo edificio durante l'importazione quando un file corrisponde alle sue regole.</span></label>
        </div>
      </Section>

      {!d.is_system && (
        <Section title="Quali documenti entrano" hint="Un documento entra qui quando la sua categoria o una sua etichetta corrisponde esattamente (oppure se lo scegli tu). Le regole non spostano file.">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Categorie"><TagEditor tags={d.rules.categories} suggestions={catNames} onChange={(v) => set({ rules: { ...d.rules, categories: v } })} /></Field>
            <Field label="Etichette"><TagEditor tags={d.rules.tags} suggestions={tagNames} onChange={(v) => set({ rules: { ...d.rules, tags: v } })} /></Field>
          </div>
        </Section>
      )}

      <Section title="Piani e stanze" hint="Ogni stanza raccoglie i documenti dell'edificio che corrispondono alle sue parole, categorie, etichette o tipi; la stanza d'ingresso tiene tutti gli altri. Gli scaffali nascono da soli dalle categorie.">
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-[8px] border border-accent/30 bg-accent-soft/40 p-3">
          <Bot className="size-4 text-accent" />
          <span className="min-w-0 flex-1 text-[13px]">Callimaco può proporre le stanze partendo dal nome, dalla descrizione e dalle categorie che hai già. Vedi la proposta prima di usarla.</span>
          <Button type="button" onClick={organize} disabled={thinking || busy}>{thinking ? <Spinner /> : <Bot className="size-3.5" />} Lascia che Callimaco organizzi questa struttura</Button>
        </div>
        {proposal && (
          <div className="mb-5 rounded-[8px] border border-line p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h4 className="font-display text-[20px]">La proposta di Callimaco</h4>
              <Badge>{proposal.external ? "servizio esterno" : "AI locale"}: {proposal.model}</Badge>
            </div>
            {proposal.reason && <p className="mb-2 font-read text-[14.5px] italic text-muted">{proposal.reason}</p>}
            <ul className="space-y-1 text-[13px]">
              {proposal.rooms.map((r, i) => (
                <li key={i}><b>{r.name}</b> <span className="text-subtle">({castle.room_kinds[r.kind] ?? r.kind}, piano {r.floor})</span>{r.description ? `: ${r.description}` : ""}
                  {r.rules.keywords?.length ? <span className="text-subtle"> · parole: {r.rules.keywords.join(", ")}</span> : null}</li>
              ))}
            </ul>
            {(proposal.categories.length > 0 || proposal.tags.length > 0) && (
              <p className="mt-2 text-[12.5px] text-subtle">Categorie e etichette già presenti da collegare: {[...proposal.categories, ...proposal.tags.map((t) => `#${t}`)].join(", ")}</p>
            )}
            <p className="mt-2 text-[12px] text-subtle">È un suggerimento dell'AI: nessuna stanza esiste finché non salvi.</p>
            <div className="mt-3 flex gap-2">
              <Button type="button" variant="primary" onClick={() => accept(proposal)}>Usa questa proposta</Button>
              <Button type="button" variant="ghost" onClick={() => setProposal(null)}>Scarta</Button>
            </div>
          </div>
        )}
        {Array.from({ length: floors }, (_, f) => f).reverse().map((f) => (
          <div key={f} className="mb-5">
            <div className="mb-2 flex items-center gap-2 text-[12.5px] text-subtle">{f === 0 ? "Piano terra" : `Piano ${f}`}</div>
            <ul className="space-y-2">
              {d.rooms.filter((r) => r.floor === f).map((r) => (
                <li key={r.key} className="rounded-[8px] border border-line p-3">
                  <div className="grid gap-2 md:grid-cols-[1fr_10rem_6rem_auto]">
                    <Input value={r.name} onChange={(e) => setRoom(r.key, { name: e.target.value })} placeholder="Nome della stanza" aria-label="Nome della stanza" maxLength={80} />
                    <Select value={r.kind} onChange={(e) => setRoom(r.key, { kind: e.target.value as RoomKind })} aria-label="Tipo di stanza">
                      {kinds.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </Select>
                    <Select value={r.floor} onChange={(e) => setRoom(r.key, { floor: Number(e.target.value) })} aria-label="Piano">
                      {Array.from({ length: Math.min(10, floors + 1) }, (_, i) => <option key={i} value={i}>{i === 0 ? "terra" : `piano ${i}`}</option>)}
                    </Select>
                    <div className="flex items-center gap-1">
                      <label className="flex items-center gap-1 text-[12px] text-subtle" title="La stanza d'ingresso raccoglie i documenti che non trovano posto altrove">
                        <input type="radio" name="fallback" checked={r.fallback} onChange={() => setRoom(r.key, { fallback: true })} /> ingresso
                      </label>
                      <Button type="button" size="icon" variant="ghost" disabled={d.rooms.length <= 1} onClick={() => set({ rooms: d.rooms.filter((x) => x.key !== r.key) })}
                        title="Togli la stanza (i documenti vanno nella stanza d'ingresso)" aria-label={`Togli ${r.name}`}><X className="size-3.5" /></Button>
                    </div>
                  </div>
                  <details className="mt-2 text-[12.5px]">
                    <summary className="cursor-pointer text-subtle hover:text-fg">Regole della stanza{r.rules.keywords.length + r.rules.categories.length + r.rules.tags.length ? ` (${r.rules.keywords.length + r.rules.categories.length + r.rules.tags.length})` : ""}</summary>
                    <div className="mt-2 grid gap-3 md:grid-cols-2">
                      <Field label="Descrizione" className="md:col-span-2"><Input value={r.description} onChange={(e) => setRoom(r.key, { description: e.target.value })} maxLength={300} /></Field>
                      <Field label="Parole (radici)"><TagEditor tags={r.rules.keywords} onChange={(v) => setRoom(r.key, { rules: { ...r.rules, keywords: v } })} /></Field>
                      <Field label="Categorie"><TagEditor tags={r.rules.categories} suggestions={catNames} onChange={(v) => setRoom(r.key, { rules: { ...r.rules, categories: v } })} /></Field>
                      <Field label="Etichette"><TagEditor tags={r.rules.tags} suggestions={tagNames} onChange={(v) => setRoom(r.key, { rules: { ...r.rules, tags: v } })} /></Field>
                      <Field label="Tipi di documento"><TagEditor tags={r.rules.types} suggestions={meta?.types ?? []} onChange={(v) => setRoom(r.key, { rules: { ...r.rules, types: v } })} /></Field>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => set({ rooms: [...d.rooms, room({ name: "", floor: floors - 1 })] })}><Plus className="size-3.5" /> Aggiungi una stanza</Button>
          <Button type="button" variant="ghost" onClick={() => set({ rooms: [...d.rooms, room({ name: "", floor: floors })] })}><Plus className="size-3.5" /> Aggiungi un piano</Button>
        </div>
      </Section>

      {selected && !selected.is_system && (
        <Section title="Posizione e stato">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12.5px] text-subtle">Sposta di un passo:</span>
            {([[0, -1.5, ArrowUp, "nord"], [0, 1.5, ArrowDown, "sud"], [-1.5, 0, ArrowLeft, "ovest"], [1.5, 0, ArrowRight, "est"]] as const).map(([dx, dz, I, l]) => (
              <Button key={l} type="button" size="icon" disabled={busy} onClick={() => onMove(selected, dx, dz)} title={`Verso ${l}`} aria-label={`Sposta verso ${l}`}><I className="size-3.5" /></Button>
            ))}
            <Button type="button" disabled={busy} onClick={() => onAutoMove(selected)}><LocateFixed className="size-3.5" /> Trova un posto libero</Button>
            <span className="flex-1" />
            <Button type="button" variant="danger" disabled={busy} onClick={() => onArchive(selected)}><Archive className="size-3.5" /> Archivia l'edificio</Button>
          </div>
          <p className="mt-2 text-[12px] text-subtle">Archiviare toglie l'edificio dal castello ma non cancella nulla: i documenti tornano alle torri e puoi ripristinarlo quando vuoi.</p>
        </Section>
      )}
    </form>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="font-display text-[24px] leading-none">{title}</h3>
      {hint && <p className="mt-1 max-w-2xl text-[12.5px] text-subtle">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}
