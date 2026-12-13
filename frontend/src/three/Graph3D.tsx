// The knowledge graph in space. Every sphere is a real document and every line a real link.
// Rooms of the library are regions on the floor (documents are pulled toward their room),
// projects are bronze anchors that gather what they link to, and the most connected documents
// stand on a pillar with their title always visible. Positions come from a small deterministic
// force layout, so the same library gives the same space on every visit.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { TOWERS } from "../lib/towers";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { AdaptiveDpr, Html, OrbitControls, PerformanceMonitor } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitImpl } from "three-stdlib";
import type { GraphData } from "../lib/api";
import { cssColor, roomOf, ROOMS, type RoomKey } from "../lib/rooms";
import { useActive, useThemeVersion } from "../lib/webgl";

type GNode = GraphData["nodes"][number];
type Vec = { x: number; y: number; z: number };

const REGION_R = 9;

/** Region centres: the rooms on a circle; the catch-all archive sits in the middle. */
function regionCentres(): Map<RoomKey, Vec> {
  const named = ROOMS.filter((r) => r.key !== "archive");
  const m = new Map<RoomKey, Vec>();
  named.forEach((r, i) => {
    const a = (i / named.length) * Math.PI * 2 - Math.PI / 2;
    m.set(r.key, { x: Math.cos(a) * REGION_R, y: 0, z: Math.sin(a) * REGION_R });
  });
  m.set("archive", { x: 0, y: 0, z: 0 });
  return m;
}

const rand = (seed: number) => { const x = Math.sin(seed * 12.9898) * 43758.5453; return x - Math.floor(x); };

function layout3d(nodes: GNode[], edges: GraphData["edges"], centres: Map<RoomKey, Vec>, degree: Map<string, number>): Map<string, Vec> {
  const n = nodes.length;
  const idx = new Map(nodes.map((d, i) => [d.id, i]));
  const home = nodes.map((d) => centres.get(roomOf(d.type).key)!);
  const pos = nodes.map((_, i) => ({
    x: home[i].x + (rand(i + 1) - 0.5) * 4, y: 1 + rand(i + 7) * 2.5, z: home[i].z + (rand(i + 13) - 0.5) * 4, vx: 0, vy: 0, vz: 0,
  }));
  const links = edges.map((e) => [idx.get(e.source), idx.get(e.target)]).filter((l): l is [number, number] => l[0] !== undefined && l[1] !== undefined);
  const iterations = n < 150 ? 260 : n < 500 ? 140 : 60;
  const k = 2.2;
  for (let it = 0; it < iterations; it++) {
    const t = 1 - it / iterations;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = pos[i].x - pos[j].x, dy = pos[i].y - pos[j].y, dz = pos[i].z - pos[j].z;
        const d2 = dx * dx + dy * dy + dz * dz + 0.01;
        if (d2 > 64) continue;
        const f = (k * k) / d2 * 0.06;
        pos[i].vx += dx * f; pos[i].vy += dy * f; pos[i].vz += dz * f;
        pos[j].vx -= dx * f; pos[j].vy -= dy * f; pos[j].vz -= dz * f;
      }
    }
    for (const [a, b] of links) {
      const dx = pos[b].x - pos[a].x, dy = pos[b].y - pos[a].y, dz = pos[b].z - pos[a].z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const f = (d - k) * 0.05;
      pos[a].vx += (dx / d) * f; pos[a].vy += (dy / d) * f; pos[a].vz += (dz / d) * f;
      pos[b].vx -= (dx / d) * f; pos[b].vy -= (dy / d) * f; pos[b].vz -= (dz / d) * f;
    }
    for (let i = 0; i < n; i++) {
      const p = pos[i];
      // pull toward the room's region, and keep connected documents a little higher
      p.vx += (home[i].x - p.x) * 0.02; p.vz += (home[i].z - p.z) * 0.02;
      const lift = 0.8 + Math.min(4, (degree.get(nodes[i].id) ?? 0) * 0.45);
      p.vy += (lift - p.y) * 0.05;
      const cap = 0.6 * t + 0.05;
      p.x += Math.max(-cap, Math.min(cap, p.vx)); p.y += Math.max(-cap, Math.min(cap, p.vy)); p.z += Math.max(-cap, Math.min(cap, p.vz));
      p.vx *= 0.5; p.vy *= 0.5; p.vz *= 0.5;
    }
  }
  return new Map(nodes.map((d, i) => [d.id, { x: pos[i].x, y: Math.max(0.35, pos[i].y), z: pos[i].z }]));
}

export interface Graph3DProps {
  nodes: GNode[];
  edges: GraphData["edges"];
  degree: Map<string, number>;
  selected: string | null;
  neighbours: Set<string> | null;
  match: string;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
  /** colour documents by tower instead of by room */
  byTower?: boolean;
}

function Node({ d, p, r, color, state, anchor, onSelect, onOpen, labels }: {
  d: GNode; p: Vec; r: number; color: THREE.Color; state: "normal" | "dim" | "on" | "selected"; anchor: boolean;
  onSelect: (id: string) => void; onOpen: (id: string) => void; labels: RefObject<HTMLDivElement>;
}) {
  const [hover, setHover] = useState(false);
  const project = d.type === "project" || d.type === "goal";
  const opacity = state === "dim" ? 0.16 : 1;
  const emissive = state === "selected" || hover ? 0.55 : state === "on" ? 0.3 : 0.08;
  const showLabel = hover || state === "selected" || (anchor && state !== "dim");
  return (
    <group position={[p.x, p.y, p.z]}>
      <mesh
        onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); setHover(true); document.body.style.cursor = "pointer"; }}
        onPointerOut={() => { setHover(false); document.body.style.cursor = ""; }}
        onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onSelect(d.id); }}
        onDoubleClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onOpen(d.id); }}
        scale={hover ? 1.25 : 1}>
        {project ? <octahedronGeometry args={[r * 1.35, 0]} /> : <sphereGeometry args={[r, 20, 14]} />}
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={emissive} roughness={0.55} metalness={project ? 0.35 : 0.05}
          transparent={opacity < 1} opacity={opacity} wireframe={!!d.archived} />
      </mesh>
      {anchor && (
        <mesh position={[0, -p.y / 2, 0]}>
          <cylinderGeometry args={[0.012, 0.012, p.y, 6]} />
          <meshBasicMaterial color={color} transparent opacity={state === "dim" ? 0.08 : 0.35} />
        </mesh>
      )}
      {showLabel && (
        <Html portal={labels} position={[0, r + 0.32, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
          <div className="whitespace-nowrap rounded-[4px] border border-line bg-surface/90 px-1.5 py-0.5 font-sans text-[11px] text-fg shadow-sm">{d.title}</div>
        </Html>
      )}
    </group>
  );
}

function Edges({ edges, pos, selected, neighbours, colors }: {
  edges: GraphData["edges"]; pos: Map<string, Vec>; selected: string | null; neighbours: Set<string> | null; colors: { line: THREE.Color; hot: THREE.Color; bg: THREE.Color };
}) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const p: number[] = [], c: number[] = [];
    for (const e of edges) {
      const a = pos.get(e.source), b = pos.get(e.target);
      if (!a || !b) continue;
      const touching = !!selected && (e.source === selected || e.target === selected);
      const col = touching ? colors.hot : neighbours ? colors.line.clone().lerp(colors.bg, 0.8) : colors.line;
      p.push(a.x, a.y, a.z, b.x, b.y, b.z);
      c.push(col.r, col.g, col.b, col.r, col.g, col.b);
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
    return g;
  }, [edges, pos, selected, neighbours, colors]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <lineSegments geometry={geo}>
      <lineBasicMaterial vertexColors transparent opacity={0.75} />
    </lineSegments>
  );
}

/** Moves the orbit target (and the camera with it) smoothly to the selected document. */
function CameraGlide({ target, reduce }: { target: Vec | null; reduce: boolean }) {
  const controls = useThree((s) => s.controls) as OrbitImpl | null;
  const goal = useRef<THREE.Vector3 | null>(null);
  useEffect(() => { goal.current = target ? new THREE.Vector3(target.x, target.y, target.z) : new THREE.Vector3(0, 1, 0); }, [target]);
  useFrame((state, dt) => {
    if (!controls || !goal.current) return;
    const from = controls.target.clone();
    const k = reduce ? 1 : Math.min(1, dt * 3.2);
    controls.target.lerp(goal.current, k);
    state.camera.position.add(controls.target.clone().sub(from));
    controls.update();
    if (controls.target.distanceTo(goal.current) < 0.005) goal.current = null;
  });
  return null;
}

export default function Graph3D({ nodes, edges, degree, selected, neighbours, match, onSelect, onOpen, byTower }: Graph3DProps) {
  const [ref, active] = useActive<HTMLDivElement>();
  // Labels go into an empty React-owned layer, not into the canvas wrapper (see Castle3D).
  const labels = useRef<HTMLDivElement>(null!);
  const themeV = useThemeVersion();
  const [dprMax, setDprMax] = useState(1.75);
  const reduce = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const centres = useMemo(regionCentres, []);
  const pos = useMemo(() => layout3d(nodes, edges, centres, degree), [nodes, edges, centres, degree]);

  const colors = useMemo(() => {
    const room = new Map<RoomKey, THREE.Color>();
    for (const r of ROOMS) room.set(r.key, new THREE.Color(cssColor(r.hue)));
    const tower = new Map(TOWERS.map((t) => [t.key as string, new THREE.Color(cssColor(t.hue))]));
    return {
      room, tower, none: new THREE.Color(cssColor("var(--subtle)")),
      line: new THREE.Color(cssColor("var(--border-strong)")),
      hot: new THREE.Color(cssColor("var(--accent)")),
      bg: new THREE.Color(cssColor("var(--bg)")),
      accent: new THREE.Color(cssColor("var(--accent)")),
    };
  }, [themeV]); // eslint-disable-line react-hooks/exhaustive-deps
  const dark = document.documentElement.classList.contains("dark");

  // anchors: the most connected documents (top 8%, at least 3 links)
  const anchors = useMemo(() => {
    const ds = nodes.map((n) => degree.get(n.id) ?? 0).sort((a, b) => b - a);
    const cut = Math.max(3, ds[Math.floor(ds.length * 0.08)] ?? 3);
    return new Set(nodes.filter((n) => (degree.get(n.id) ?? 0) >= cut).map((n) => n.id));
  }, [nodes, degree]);

  const occupied = useMemo(() => new Set(nodes.map((n) => roomOf(n.type).key)), [nodes]);
  const target = selected ? pos.get(selected) ?? null : null;

  return (
    <div ref={ref} className="relative h-full w-full">
      <Canvas frameloop={active ? "always" : "never"} dpr={[1, dprMax]} camera={{ position: [0, 21, 29], fov: 42 }}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power" }} onPointerMissed={() => onSelect(null)}>
        <PerformanceMonitor onDecline={() => setDprMax(1)} />
        <AdaptiveDpr pixelated={false} />
        <fog attach="fog" args={[colors.bg, 26, 58]} />
        <ambientLight intensity={dark ? 0.45 : 0.95} />
        <hemisphereLight args={[dark ? "#fff3df" : "#ffffff", dark ? "#101113" : "#cfc4ae", dark ? 0.55 : 0.8]} />
        <directionalLight position={[6, 14, 8]} intensity={dark ? 1.1 : 1.5} color="#fff0d8" />
        <OrbitControls makeDefault enableDamping dampingFactor={0.08} minDistance={4} maxDistance={60} maxPolarAngle={Math.PI * 0.49}
          autoRotate={!reduce && !selected} autoRotateSpeed={0.25} />
        <CameraGlide target={target} reduce={reduce} />

        {/* rooms as regions on the floor */}
        {ROOMS.filter((r) => occupied.has(r.key)).map((r) => {
          const c = centres.get(r.key)!;
          const col = colors.room.get(r.key)!;
          return (
            <group key={r.key} position={[c.x, 0, c.z]}>
              <mesh rotation={[-Math.PI / 2, 0, 0]}>
                <circleGeometry args={[r.key === "archive" ? 3 : 4.2, 64]} />
                <meshBasicMaterial color={col} transparent opacity={dark ? 0.1 : 0.16} depthWrite={false} />
              </mesh>
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
                <ringGeometry args={[r.key === "archive" ? 2.97 : 4.17, r.key === "archive" ? 3 : 4.2, 96]} />
                <meshBasicMaterial color={col} transparent opacity={0.45} depthWrite={false} />
              </mesh>
              <Html portal={labels} position={[0, 0.02, r.key === "archive" ? 3.4 : 4.7]} center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
                <div className="whitespace-nowrap font-display text-[15px] text-muted">{r.name}</div>
              </Html>
            </group>
          );
        })}

        <Edges edges={edges} pos={pos} selected={selected} neighbours={neighbours} colors={colors} />
        {nodes.map((d) => {
          const p = pos.get(d.id)!;
          const deg = degree.get(d.id) ?? 0;
          const r = 0.16 + Math.min(0.34, Math.sqrt(deg) * 0.09);
          const isMatch = !!match && d.title.toLowerCase().includes(match);
          const state = d.id === selected ? "selected" : neighbours ? (neighbours.has(d.id) ? "on" : "dim") : match ? (isMatch ? "on" : "dim") : "normal";
          const project = d.type === "project" || d.type === "goal";
          return (
            <Node key={d.id} d={d} p={p} r={r} color={byTower ? colors.tower.get(d.tower ?? "") ?? colors.none : project ? colors.accent : colors.room.get(roomOf(d.type).key)!}
              state={state} anchor={anchors.has(d.id) || isMatch} onSelect={(id) => onSelect(id === selected ? null : id)} onOpen={onOpen} labels={labels} />
          );
        })}
      </Canvas>
      <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden" />
    </div>
  );
}
