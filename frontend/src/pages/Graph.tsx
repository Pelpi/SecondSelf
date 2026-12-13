import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Background, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow,
  type Edge, type Node, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowLeft, ArrowRight, Box, ExternalLink, Network, Sparkles, Waypoints, X } from "lucide-react";
import { ai, type Candidate, type RelationCandidate } from "../lib/ai";
import { TOWERS, towerByKey } from "../lib/towers";
import { api, docUrl, type GraphData } from "../lib/api";
import { label } from "../lib/i18n";
import { TypeIcon, typeStyle } from "../lib/types";
import { useDataChanged } from "../lib/useApi";
import { cn } from "../lib/utils";
import { cssColor } from "../lib/rooms";
import { hasWebGL } from "../lib/webgl";
import { Button, Empty, Input, Loading, PageHeader, Segmented } from "../components/ui";

const Graph3D = lazy(() => import("../three/Graph3D"));
type Mode = "2d" | "3d";

type GNode = GraphData["nodes"][number];
type NodeData = { doc: GNode; degree: number; dim: boolean; focus: boolean; byTower: boolean };
type ColorBy = "type" | "tower";
const towerHue = (t: string | null) => towerByKey(t)?.hue ?? "var(--subtle)";

/** Small deterministic force layout: good enough for a personal graph (hundreds of nodes). */
function layout(nodes: GNode[], edges: GraphData["edges"]): Map<string, { x: number; y: number }> {
  const n = nodes.length;
  const idx = new Map(nodes.map((d, i) => [d.id, i]));
  const pos = nodes.map((_, i) => {
    const a = i * 2.399963; // golden angle spiral as a stable start
    const r = 40 * Math.sqrt(i + 1);
    return { x: Math.cos(a) * r, y: Math.sin(a) * r, vx: 0, vy: 0 };
  });
  const links = edges.map((e) => [idx.get(e.source), idx.get(e.target)]).filter((l): l is [number, number] => l[0] !== undefined && l[1] !== undefined);
  const iterations = n < 120 ? 300 : n < 400 ? 160 : 70;
  const k = 120;
  for (let it = 0; it < iterations; it++) {
    const t = 1 - it / iterations;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = pos[i].x - pos[j].x, dy = pos[i].y - pos[j].y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 0.01) { dx = Math.random(); dy = Math.random(); d2 = 1; }
        if (d2 > 250000) continue;
        const f = (k * k) / d2;
        pos[i].vx += dx * f * 0.05; pos[i].vy += dy * f * 0.05;
        pos[j].vx -= dx * f * 0.05; pos[j].vy -= dy * f * 0.05;
      }
    }
    for (const [a, b] of links) {
      const dx = pos[b].x - pos[a].x, dy = pos[b].y - pos[a].y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - k) * 0.04;
      pos[a].vx += (dx / d) * f; pos[a].vy += (dy / d) * f;
      pos[b].vx -= (dx / d) * f; pos[b].vy -= (dy / d) * f;
    }
    for (const p of pos) {
      p.vx -= p.x * 0.012; p.vy -= p.y * 0.012; // gentle gravity keeps islands close
      const cap = 30 * t + 2;
      p.x += Math.max(-cap, Math.min(cap, p.vx));
      p.y += Math.max(-cap, Math.min(cap, p.vy));
      p.vx *= 0.5; p.vy *= 0.5;
    }
  }
  return new Map(nodes.map((d, i) => [d.id, { x: pos[i].x, y: pos[i].y }]));
}

function DocNode({ data, selected }: NodeProps<Node<NodeData>>) {
  const { doc, degree, dim, focus, byTower } = data;
  const hue = byTower ? towerHue(doc.tower) : typeStyle(doc.type).hue;
  return (
    <div className={cn("flex max-w-56 items-center gap-1.5 rounded-full border bg-surface py-1 pl-1 pr-3 shadow-sm transition-opacity",
      dim ? "opacity-20" : "opacity-100", doc.archived && "border-dashed")}
      style={{ borderColor: selected || focus ? hue : "var(--border-strong)", boxShadow: selected ? `0 0 0 3px color-mix(in srgb, ${hue} 25%, transparent)` : undefined }}>
      <Handle type="target" position={Position.Top} className="!opacity-0 !pointer-events-none" />
      {byTower ? <span className="ml-1 size-3 shrink-0 rounded-full" style={{ background: hue }} title={towerByKey(doc.tower)?.name} /> : <TypeIcon type={doc.type} size="sm" className="rounded-full" />}
      <span className={cn("truncate text-[12px]", degree > 3 && "font-medium")}>{doc.title}</span>
      <Handle type="source" position={Position.Bottom} className="!opacity-0 !pointer-events-none" />
    </div>
  );
}
const nodeTypes = { doc: DocNode };

function GraphCanvas({ data, mode, suggested }: { data: GraphData; mode: Mode; suggested: Candidate<RelationCandidate>[] }) {
  const nav = useNavigate();
  const { fitView, setCenter, getNode } = useReactFlow();
  const [selected, setSelected] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [orphans, setOrphans] = useState(true);
  const [q, setQ] = useState("");
  const [colorBy, setColorBy] = useState<ColorBy>(() => (localStorage.getItem("ss-graph-color") as ColorBy) ?? "tower");
  const [showAI, setShowAI] = useState(true);
  useEffect(() => { localStorage.setItem("ss-graph-color", colorBy); }, [colorBy]);
  const byTower = colorBy === "tower";

  const degree = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of data.edges) { m.set(e.source, (m.get(e.source) ?? 0) + 1); m.set(e.target, (m.get(e.target) ?? 0) + 1); }
    return m;
  }, [data]);
  const visibleNodes = useMemo(() => data.nodes.filter((n) => !hidden.has(n.type ?? "") && (orphans || degree.get(n.id))), [data, hidden, orphans, degree]);
  const visibleIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);
  const visibleEdges = useMemo(() => data.edges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target)), [data, visibleIds]);
  // relations proposed by the AI and not yet reviewed: drawn apart, never counted as recorded links
  const aiEdges = useMemo(() => (showAI ? suggested : []).filter((c) => visibleIds.has(c.data.source) && visibleIds.has(c.data.target)), [showAI, suggested, visibleIds]);
  const towerOf = useMemo(() => new Map(data.nodes.map((n) => [n.id, n.tower])), [data]);
  const crossTower = useMemo(() => visibleEdges.filter((e) => towerOf.get(e.source) && towerOf.get(e.target) && towerOf.get(e.source) !== towerOf.get(e.target)).length, [visibleEdges, towerOf]);
  const positions = useMemo(() => layout(visibleNodes, visibleEdges), [visibleNodes, visibleEdges]);
  const neighbors = useMemo(() => {
    if (!selected) return null;
    const s = new Set([selected]);
    for (const e of visibleEdges) { if (e.source === selected) s.add(e.target); if (e.target === selected) s.add(e.source); }
    return s;
  }, [selected, visibleEdges]);
  const match = q.trim().toLowerCase();

  const nodes: Node<NodeData>[] = visibleNodes.map((d) => ({
    id: d.id, type: "doc", position: positions.get(d.id) ?? { x: 0, y: 0 }, selected: d.id === selected,
    // nodes are rebuilt every render (controlled, no onNodesChange): an initial size lets the minimap draw them
    initialWidth: 150, initialHeight: 26,
    data: { byTower, doc: d, degree: degree.get(d.id) ?? 0, dim: neighbors ? !neighbors.has(d.id) : !!match && !d.title.toLowerCase().includes(match), focus: !!match && d.title.toLowerCase().includes(match) },
  }));
  const edges: Edge[] = visibleEdges.map((e) => {
    const on = neighbors ? neighbors.has(e.source) && neighbors.has(e.target) && (e.source === selected || e.target === selected) : true;
    const typed = e.rel !== "related" && e.rel !== "mentions";
    return {
      id: `${e.source}->${e.target}`, source: e.source, target: e.target,
      label: typed && on ? label.rel(e.rel) : undefined,
      style: { stroke: on && neighbors ? "var(--accent)" : "var(--border-strong)", strokeWidth: on && neighbors ? 1.6 : 1, opacity: on ? 1 : 0.15, strokeDasharray: e.rel === "mentions" ? "4 3" : undefined },
      labelStyle: { fontSize: 10, fill: "var(--muted)" }, labelBgStyle: { fill: "var(--surface)" },
      markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: "var(--border-strong)" },
    };
  });

  for (const c of aiEdges) {
    const on = neighbors ? c.data.source === selected || c.data.target === selected : true;
    edges.push({
      id: `ai:${c.id}`, source: c.data.source, target: c.data.target, label: on && neighbors ? `suggerita: ${label.rel(c.data.relation)}` : undefined,
      style: { stroke: "var(--tower-personale)", strokeWidth: 1.2, strokeDasharray: "2 5", opacity: on ? 0.9 : 0.12 },
      labelStyle: { fontSize: 10, fill: "var(--tower-personale)" }, labelBgStyle: { fill: "var(--surface)" },
    });
  }

  useEffect(() => {
    if (mode !== "2d") return;
    const h = setTimeout(() => fitView({ padding: 0.15, duration: 300 }), 50);
    return () => clearTimeout(h);
  }, [visibleNodes.length, fitView, mode]);
  const focusFirst = () => {
    const hit = visibleNodes.find((n) => n.title.toLowerCase().includes(match));
    if (!hit) return;
    setSelected(hit.id);
    const node = mode === "2d" && getNode(hit.id);
    if (node) setCenter(node.position.x + 60, node.position.y, { zoom: 1.3, duration: 400 });
  };
  const minimapColor = useMemo(() => {
    const cache = new Map<string, string>();
    return (type: string | null) => {
      const k = type ?? "";
      if (!cache.has(k)) cache.set(k, cssColor(byTower ? towerHue(type) : typeStyle(type).hue));
      return cache.get(k)!;
    };
  }, [byTower]);

  const types = [...new Set(data.nodes.map((n) => n.type ?? ""))].sort();
  const sel = selected ? data.nodes.find((n) => n.id === selected) : null;
  const selLinks = sel ? data.edges.filter((e) => e.source === sel.id || e.target === sel.id) : [];
  const title = (id: string) => data.nodes.find((n) => n.id === id)?.title ?? id;

  return (
    <div className="relative h-full">
      {mode === "3d" ? (
        <Suspense fallback={<div className="grid h-full place-items-center"><Loading label="Preparo lo spazio" /></div>}>
          <Graph3D nodes={visibleNodes} edges={visibleEdges} degree={degree} selected={selected} neighbours={neighbors} match={match}
            onSelect={setSelected} onOpen={(id) => nav(docUrl(id))} byTower={byTower} />
        </Suspense>
      ) : (
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} minZoom={0.1} maxZoom={2.5} fitView
        nodesConnectable={false} onlyRenderVisibleElements proOptions={{ hideAttribution: true }}
        onNodeClick={(_, n) => setSelected(n.id === selected ? null : n.id)}
        onNodeDoubleClick={(_, n) => nav(docUrl(n.id))}
        onPaneClick={() => setSelected(null)}>
        <Background gap={24} size={1} color="var(--border)" />
        <Controls showInteractive={false} className="!shadow-none [&>button]:!border-line [&>button]:!bg-surface [&>button]:!fill-[var(--muted)]" />
        <MiniMap pannable zoomable nodeColor={(n) => minimapColor(byTower ? (n.data as NodeData).doc.tower : (n.data as NodeData).doc.type)} maskColor="rgba(120,110,95,0.18)" style={{ background: "var(--surface)", border: "1px solid var(--border)" }} />
      </ReactFlow>
      )}

      <div className="absolute left-4 top-4 w-64 space-y-2.5 rounded-[8px] border border-line bg-surface/95 p-3 text-[12px] backdrop-blur">
        <Input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && focusFirst()} placeholder="Trova un documento (Invio)" aria-label="Trova un documento nel grafo" />
        <div className="flex flex-wrap gap-1">
          {types.map((ty) => (
            <button key={ty} onClick={() => setHidden((h) => { const n = new Set(h); n.has(ty) ? n.delete(ty) : n.add(ty); return n; })}
              className={cn("flex h-6 items-center gap-1 rounded-full border px-2 transition-colors cursor-pointer", hidden.has(ty) ? "border-line text-subtle line-through opacity-60" : "border-line-strong hover:border-accent")}
              title={hidden.has(ty) ? "Mostra" : "Nascondi"} aria-pressed={!hidden.has(ty)}>
              <span className="size-2 rounded-full" style={{ background: typeStyle(ty).hue }} />{label.type(ty)}
            </button>
          ))}
        </div>
        <Segmented value={colorBy} onChange={setColorBy} className="w-full" options={[{ value: "tower", label: "Colore per torre" }, { value: "type", label: "Per tipo" }]} />
        {byTower && (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {TOWERS.map((t) => <span key={t.key} className="flex items-center gap-1"><span className="size-2 rounded-full" style={{ background: t.hue }} />{t.short}</span>)}
          </div>
        )}
        <div className="space-y-1 border-y border-line py-2">
          <div className="flex items-center gap-2 text-muted"><svg width="22" height="6" aria-hidden><line x1="0" y1="3" x2="22" y2="3" stroke="var(--border-strong)" strokeWidth="1.5" /></svg> Registrata da te (metadati)</div>
          <div className="flex items-center gap-2 text-muted"><svg width="22" height="6" aria-hidden><line x1="0" y1="3" x2="22" y2="3" stroke="var(--border-strong)" strokeWidth="1.5" strokeDasharray="4 3" /></svg> Citata nel testo con [[id]]</div>
          <label className="flex items-center gap-2 text-muted cursor-pointer">
            <input type="checkbox" checked={showAI} onChange={(e) => setShowAI(e.target.checked)} className="accent-[var(--accent)]" />
            <svg width="22" height="6" aria-hidden><line x1="0" y1="3" x2="22" y2="3" stroke="var(--tower-personale)" strokeWidth="1.5" strokeDasharray="2 4" /></svg>
            Suggerita dall'AI, da verificare ({suggested.length})
          </label>
          {suggested.length > 0 && <Link to="/maintenance" className="flex items-center gap-1 pl-6 text-[11.5px] text-subtle hover:text-fg"><Sparkles className="size-3" /> Verifica i suggerimenti nel Restauro</Link>}
        </div>
        <label className="flex items-center gap-2 text-muted cursor-pointer"><input type="checkbox" checked={orphans} onChange={(e) => setOrphans(e.target.checked)} className="accent-[var(--accent)]" /> Mostra documenti senza collegamenti</label>
        <div className="text-subtle"><span className="tnum">{visibleNodes.length}</span> documenti, <span className="tnum">{visibleEdges.length}</span> collegamenti{crossTower ? <>, <span className="tnum">{crossTower}</span> tra torri diverse</> : null}{aiEdges.length ? <>, <span className="tnum">{aiEdges.length}</span> suggeriti</> : null}. Doppio clic per aprire.</div>
        {mode === "3d" && <div className="border-t border-line pt-2 text-subtle">Le sale sono regioni sul pavimento, i progetti ottaedri bronzo, i documenti più collegati stanno su un pilastro col titolo visibile. Trascina per ruotare, rotella per avvicinarti.</div>}
      </div>

      {sel && (
        <div className="absolute right-4 top-4 w-72 rounded-[8px] border border-line bg-surface/95 p-4 text-[12px] backdrop-blur animate-in">
          <div className="flex items-start gap-2">
            <TypeIcon type={sel.type} />
            <div className="min-w-0 flex-1"><div className="font-read text-[16px] leading-snug">{sel.title}</div><div className="text-subtle">{label.type(sel.type)}{sel.category ? `, ${sel.category}` : ""}</div></div>
            <button onClick={() => setSelected(null)} className="text-subtle hover:text-fg cursor-pointer" aria-label="Chiudi"><X className="size-4" /></button>
          </div>
          <div className="mt-3 max-h-52 space-y-1 overflow-y-auto">
            {selLinks.length === 0 && <p className="text-subtle">Nessun collegamento.</p>}
            {selLinks.map((e) => (
              <button key={`${e.source}-${e.target}`} onClick={() => setSelected(e.source === sel.id ? e.target : e.source)} className="flex w-full items-center gap-1.5 text-left hover:text-accent cursor-pointer">
                {e.source === sel.id ? <ArrowRight className="size-3 shrink-0 text-subtle" aria-label="verso" /> : <ArrowLeft className="size-3 shrink-0 text-subtle" aria-label="da" />}
                <span className="truncate">{title(e.source === sel.id ? e.target : e.source)}</span>
                <span className="ml-auto shrink-0 text-[10px] text-subtle">{label.rel(e.rel)}</span>
              </button>
            ))}
          </div>
          {(() => {
            const mine = suggested.filter((c) => c.data.source === sel.id || c.data.target === sel.id);
            return mine.length > 0 && (
              <div className="mt-3 border-t border-line pt-2">
                <p className="mb-1 text-[11px] font-medium" style={{ color: "var(--tower-personale)" }}>Suggeriti dall'AI, non confermati</p>
                {mine.map((c) => {
                  const other = c.data.source === sel.id ? c.data.target : c.data.source;
                  return (
                    <button key={c.id} onClick={() => setSelected(other)} title={c.data.explanation} className="flex w-full items-center gap-1.5 text-left text-muted hover:text-accent cursor-pointer">
                      <Sparkles className="size-3 shrink-0" /><span className="truncate">{title(other)}</span>
                      <span className="ml-auto shrink-0 text-[10px] text-subtle">{label.rel(c.data.relation)}, {Math.round(c.data.confidence * 100)}%</span>
                    </button>
                  );
                })}
              </div>
            );
          })()}
          <Link to={docUrl(sel.id)} className="mt-3 inline-flex"><Button size="sm"><ExternalLink className="size-3" /> Apri documento</Button></Link>
        </div>
      )}
    </div>
  );
}

export function GraphPage() {
  const [data, setData] = useState<GraphData | null>(null);
  const [archived, setArchived] = useState(false);
  const webgl = hasWebGL();
  const [mode, setMode] = useState<Mode>(() => (webgl && localStorage.getItem("ss-graph-mode") === "3d" ? "3d" : "2d"));
  const [suggested, setSuggested] = useState<Candidate<RelationCandidate>[]>([]);
  const load = useCallback(async () => {
    setData(await api.graph(archived));
    ai.relations().then((r) => setSuggested(r.candidates.filter((c) => c.status === "pending"))).catch(() => setSuggested([]));
  }, [archived]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { localStorage.setItem("ss-graph-mode", mode); }, [mode]);
  useDataChanged(load);

  return (
    <div className="flex h-[calc(100vh-3rem)] min-h-[620px] flex-col px-8 pb-6 pt-8">
      <PageHeader kicker="Il castello" title="Il Grafo della Conoscenza"
        subtitle="I collegamenti registrati da te (metadati e link [[id]]) sono linee piene o tratteggiate; quelli proposti dall'AI restano a puntini finché non li confermi. Clic su un documento per evidenziarne i vicini."
        actions={
          <div className="flex flex-wrap items-center gap-4">
            {webgl ? (
              <Segmented value={mode} onChange={setMode} options={[
                { value: "2d", label: <><Waypoints className="size-3.5" /> Piano</> },
                { value: "3d", label: <><Box className="size-3.5" /> Spazio</> },
              ]} />
            ) : <span className="text-[12px] text-subtle" title="Il browser non offre WebGL">Vista nello spazio non disponibile su questo dispositivo</span>}
            <label className="flex items-center gap-2 text-[12.5px] text-muted cursor-pointer"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} className="accent-[var(--accent)]" /> Includi archiviati</label>
          </div>
        } />
      {!data ? <Loading label="Traccio i collegamenti" /> : data.nodes.length === 0 ? (
        <div className="rounded-[8px] border border-dashed border-line-strong py-6"><Empty icon={<Network className="size-6" />}>Nessun documento. Il grafo si popola man mano che crei e colleghi documenti.</Empty></div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[8px] border border-line bg-surface">
          {data.edges.length === 0 && <div className="border-b border-line bg-accent-soft px-4 py-2 text-[12.5px] text-accent">Nessun collegamento ancora: apri un documento e usa “Collega” per creare relazioni.</div>}
          <div className="relative min-h-0 flex-1"><div className="absolute inset-0"><ReactFlowProvider><GraphCanvas data={data} mode={mode} suggested={suggested} /></ReactFlowProvider></div></div>
        </div>
      )}
    </div>
  );
}
