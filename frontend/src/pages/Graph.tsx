import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Background, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow,
  type Edge, type Node, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ExternalLink, Network, X } from "lucide-react";
import { api, docUrl, type GraphData } from "../lib/api";
import { label } from "../lib/i18n";
import { TypeIcon, typeStyle } from "../lib/types";
import { useDataChanged } from "../lib/useApi";
import { cn } from "../lib/utils";
import { Button, Empty, Input, Loading, PageHeader } from "../components/ui";

type GNode = GraphData["nodes"][number];
type NodeData = { doc: GNode; degree: number; dim: boolean; focus: boolean };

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
  const { doc, degree, dim, focus } = data;
  const hue = typeStyle(doc.type).hue;
  return (
    <div className={cn("flex max-w-56 items-center gap-1.5 rounded-full border bg-surface py-1 pl-1 pr-3 shadow-sm transition-opacity",
      dim ? "opacity-20" : "opacity-100", doc.archived && "border-dashed")}
      style={{ borderColor: selected || focus ? hue : "var(--border-strong)", boxShadow: selected ? `0 0 0 3px color-mix(in srgb, ${hue} 25%, transparent)` : undefined }}>
      <Handle type="target" position={Position.Top} className="!opacity-0 !pointer-events-none" />
      <TypeIcon type={doc.type} size="sm" className="rounded-full" />
      <span className={cn("truncate text-[12px]", degree > 3 && "font-medium")}>{doc.title}</span>
      <Handle type="source" position={Position.Bottom} className="!opacity-0 !pointer-events-none" />
    </div>
  );
}
const nodeTypes = { doc: DocNode };

function GraphCanvas({ data }: { data: GraphData }) {
  const nav = useNavigate();
  const { fitView, setCenter, getNode } = useReactFlow();
  const [selected, setSelected] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [orphans, setOrphans] = useState(true);
  const [q, setQ] = useState("");

  const degree = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of data.edges) { m.set(e.source, (m.get(e.source) ?? 0) + 1); m.set(e.target, (m.get(e.target) ?? 0) + 1); }
    return m;
  }, [data]);
  const visibleNodes = useMemo(() => data.nodes.filter((n) => !hidden.has(n.type ?? "") && (orphans || degree.get(n.id))), [data, hidden, orphans, degree]);
  const visibleIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);
  const visibleEdges = useMemo(() => data.edges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target)), [data, visibleIds]);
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
    data: { doc: d, degree: degree.get(d.id) ?? 0, dim: neighbors ? !neighbors.has(d.id) : !!match && !d.title.toLowerCase().includes(match), focus: !!match && d.title.toLowerCase().includes(match) },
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

  useEffect(() => { const h = setTimeout(() => fitView({ padding: 0.15, duration: 300 }), 50); return () => clearTimeout(h); }, [visibleNodes.length, fitView]);
  const focusFirst = () => {
    const hit = visibleNodes.find((n) => n.title.toLowerCase().includes(match));
    const node = hit && getNode(hit.id);
    if (hit && node) { setSelected(hit.id); setCenter(node.position.x + 60, node.position.y, { zoom: 1.3, duration: 400 }); }
  };

  const types = [...new Set(data.nodes.map((n) => n.type ?? ""))].sort();
  const sel = selected ? data.nodes.find((n) => n.id === selected) : null;
  const selLinks = sel ? data.edges.filter((e) => e.source === sel.id || e.target === sel.id) : [];
  const title = (id: string) => data.nodes.find((n) => n.id === id)?.title ?? id;

  return (
    <div className="relative h-full">
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} minZoom={0.1} maxZoom={2.5} fitView
        nodesConnectable={false} onlyRenderVisibleElements proOptions={{ hideAttribution: true }}
        onNodeClick={(_, n) => setSelected(n.id === selected ? null : n.id)}
        onNodeDoubleClick={(_, n) => nav(docUrl(n.id))}
        onPaneClick={() => setSelected(null)}>
        <Background gap={24} size={1} color="var(--border)" />
        <Controls showInteractive={false} className="!shadow-none [&>button]:!border-line [&>button]:!bg-surface [&>button]:!fill-[var(--muted)]" />
        <MiniMap pannable zoomable nodeColor={(n) => typeStyle((n.data as NodeData).doc.type).hue} maskColor="rgba(120,120,130,0.18)" style={{ background: "var(--surface)", border: "1px solid var(--border)" }} />
      </ReactFlow>

      <div className="absolute left-4 top-4 w-64 space-y-2 rounded-lg border border-line bg-surface/95 p-3 text-[12px] shadow-sm backdrop-blur">
        <Input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && focusFirst()} placeholder="Trova un nodo… (Invio)" />
        <div className="flex flex-wrap gap-1">
          {types.map((ty) => (
            <button key={ty} onClick={() => setHidden((h) => { const n = new Set(h); n.has(ty) ? n.delete(ty) : n.add(ty); return n; })}
              className={cn("flex items-center gap-1 rounded border px-1.5 h-6 cursor-pointer", hidden.has(ty) ? "border-line text-subtle line-through opacity-60" : "border-line-strong")}
              title={hidden.has(ty) ? "Mostra" : "Nascondi"}>
              <span className="size-2 rounded-full" style={{ background: typeStyle(ty).hue }} />{label.type(ty)}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-muted cursor-pointer"><input type="checkbox" checked={orphans} onChange={(e) => setOrphans(e.target.checked)} className="accent-[var(--accent)]" /> Mostra documenti senza collegamenti</label>
        <div className="text-subtle">{visibleNodes.length} nodi · {visibleEdges.length} collegamenti · doppio clic per aprire</div>
      </div>

      {sel && (
        <div className="absolute right-4 top-4 w-72 rounded-lg border border-line bg-surface/95 p-4 text-[12px] shadow-sm backdrop-blur animate-in">
          <div className="flex items-start gap-2">
            <TypeIcon type={sel.type} />
            <div className="min-w-0 flex-1"><div className="text-[13px] font-medium leading-snug">{sel.title}</div><div className="text-subtle">{label.type(sel.type)}{sel.category ? ` · ${sel.category}` : ""}</div></div>
            <button onClick={() => setSelected(null)} className="text-subtle hover:text-fg cursor-pointer" aria-label="Chiudi"><X className="size-4" /></button>
          </div>
          <div className="mt-3 max-h-52 space-y-1 overflow-y-auto">
            {selLinks.length === 0 && <p className="text-subtle">Nessun collegamento.</p>}
            {selLinks.map((e) => (
              <button key={`${e.source}-${e.target}`} onClick={() => setSelected(e.source === sel.id ? e.target : e.source)} className="flex w-full items-center gap-1.5 text-left hover:text-accent cursor-pointer">
                <span className="text-subtle">{e.source === sel.id ? "→" : "←"}</span>
                <span className="truncate">{title(e.source === sel.id ? e.target : e.source)}</span>
                <span className="ml-auto shrink-0 text-[10px] text-subtle">{label.rel(e.rel)}</span>
              </button>
            ))}
          </div>
          <Link to={docUrl(sel.id)} className="mt-3 inline-flex"><Button size="sm"><ExternalLink className="size-3" /> Apri documento</Button></Link>
        </div>
      )}
    </div>
  );
}

export function GraphPage() {
  const [data, setData] = useState<GraphData | null>(null);
  const [archived, setArchived] = useState(false);
  const load = useCallback(async () => setData(await api.graph(archived)), [archived]);
  useEffect(() => { load(); }, [load]);
  useDataChanged(load);

  return (
    <div className="flex h-full flex-col px-8 pt-8 pb-6 animate-in">
      <PageHeader title="Grafo della conoscenza" subtitle="Collegamenti dai metadati (related) e dai link [[id]] nel testo. Clic su un nodo per evidenziarne i vicini."
        actions={<label className="flex items-center gap-2 text-[12px] text-muted cursor-pointer"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} className="accent-[var(--accent)]" /> Includi archiviati</label>} />
      {!data ? <Loading /> : data.nodes.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface"><Empty icon={<Network className="size-6" />}>Nessun documento. Il grafo si popola man mano che crei e colleghi documenti.</Empty></div>
      ) : (
        <div className="min-h-[480px] flex-1 overflow-hidden rounded-lg border border-line bg-surface">
          {data.edges.length === 0 && <div className="border-b border-line bg-accent-soft px-4 py-2 text-[12px] text-accent">Nessun collegamento ancora: apri un documento e usa “Collega” per creare relazioni.</div>}
          <ReactFlowProvider><GraphCanvas data={data} /></ReactFlowProvider>
        </div>
      )}
    </div>
  );
}
