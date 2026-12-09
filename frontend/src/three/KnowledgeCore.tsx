// "La Rotonda": the entrance's centrepiece. The rooms of the library stand in a circle, each a
// stack of thin volumes (one slab per document, or per group of documents in large libraries).
// Arcs between stacks are the real links between rooms; the luminous core at the centre grows
// with the number of connections. Everything is computed from the knowledge base: an empty
// library shows empty plinths.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { AdaptiveDpr, Html, PerformanceMonitor } from "@react-three/drei";
import * as THREE from "three";
import { cssColor, ROOMS, type RoomKey } from "../lib/rooms";
import { lowPower, useActive, useThemeVersion } from "../lib/webgl";

export interface CoreRoom { key: RoomKey; name: string; plain: string; hue: string; count: number }
export interface CoreData { rooms: CoreRoom[]; arcs: { a: RoomKey; b: RoomKey; n: number }[]; links: number }

const RADIUS = 3.1;
const SLAB_H = 0.055;
const SLAB_GAP = 0.022;
const MAX_SLABS = 56;

/** Deterministic pseudo-random in [0,1) so the sculpture looks the same on every visit. */
const rand = (seed: number) => { const x = Math.sin(seed * 12.9898) * 43758.5453; return x - Math.floor(x); };

function Stack({ room, index, total, color, onOpen, reduce, labels }: {
  room: CoreRoom; index: number; total: number; color: THREE.Color; onOpen: (k: RoomKey) => void; reduce: boolean;
  labels: RefObject<HTMLDivElement>;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const group = useRef<THREE.Group>(null);
  const [hover, setHover] = useState(false);
  const slabs = Math.min(MAX_SLABS, room.count);
  const per = room.count > MAX_SLABS ? Math.ceil(room.count / MAX_SLABS) : 1;
  const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
  const x = Math.cos(angle) * RADIUS, z = Math.sin(angle) * RADIUS;
  const height = slabs * (SLAB_H + SLAB_GAP);

  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    for (let i = 0; i < slabs; i++) {
      const r = rand(index * 101 + i);
      o.position.set((r - 0.5) * 0.08, SLAB_H / 2 + i * (SLAB_H + SLAB_GAP), (rand(i * 7 + index) - 0.5) * 0.08);
      o.rotation.set(0, (r - 0.5) * 0.35, 0);
      const s = 0.82 + rand(i * 3 + index * 13) * 0.3;
      o.scale.set(s, 1, 0.75 + rand(i * 5 + index) * 0.3);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      c.copy(color).offsetHSL(0, -0.05 + r * 0.08, -0.12 + rand(i + index * 31) * 0.24);
      m.setColorAt(i, c);
    }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [slabs, color, index]);

  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    const target = hover ? 0.22 : 0;
    g.position.y += (target - g.position.y) * Math.min(1, dt * (reduce ? 60 : 8));
  });

  return (
    <group position={[x, 0, z]} rotation={[0, -angle + Math.PI / 2, 0]}>
      {/* plinth */}
      <mesh position={[0, -0.04, 0]} receiveShadow>
        <cylinderGeometry args={[0.78, 0.82, 0.08, 48]} />
        <meshStandardMaterial color={color} roughness={0.9} metalness={0.05} transparent opacity={hover ? 0.55 : 0.28} />
      </mesh>
      <group ref={group}>
        {slabs > 0 && (
          <instancedMesh ref={mesh} args={[undefined, undefined, slabs]} castShadow
            onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = "pointer"; }}
            onPointerOut={() => { setHover(false); document.body.style.cursor = ""; }}
            onClick={(e) => { e.stopPropagation(); onOpen(room.key); }}>
            <boxGeometry args={[0.95, SLAB_H, 0.62]} />
            <meshStandardMaterial roughness={0.62} metalness={0.12} emissive={color} emissiveIntensity={hover ? 0.32 : 0.06} />
          </instancedMesh>
        )}
        {/* invisible hit target so empty rooms are clickable too */}
        <mesh position={[0, Math.max(height, 0.4) / 2, 0]} visible={false}
          onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = "pointer"; }}
          onPointerOut={() => { setHover(false); document.body.style.cursor = ""; }}
          onClick={(e) => { e.stopPropagation(); onOpen(room.key); }}>
          <boxGeometry args={[1.1, Math.max(height, 0.4), 0.9]} />
        </mesh>
      </group>
      <Html portal={labels} position={[0, height + 0.55, 0]} center distanceFactor={9} zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
        <div className={`whitespace-nowrap text-center transition-opacity duration-300 ${hover ? "opacity-100" : "opacity-0"}`}>
          <div className="font-display text-[22px] leading-none text-fg">{room.name}</div>
          <div className="mt-1 text-[12px] text-muted">{room.count === 0 ? "ancora vuota" : `${room.count} ${room.count === 1 ? "documento" : "documenti"}`}{per > 1 ? `, una lastra ogni ${per}` : ""}</div>
        </div>
      </Html>
    </group>
  );
}

function Arcs({ data, colors }: { data: CoreData; colors: Map<RoomKey, THREE.Color> }) {
  const lines = useMemo(() => {
    const idx = new Map(data.rooms.map((r, i) => [r.key, i]));
    const max = Math.max(1, ...data.arcs.map((a) => a.n));
    return data.arcs.flatMap((a) => {
      const ia = idx.get(a.a), ib = idx.get(a.b);
      if (ia === undefined || ib === undefined) return [];
      const pos = (i: number) => {
        const ang = (i / data.rooms.length) * Math.PI * 2 - Math.PI / 2;
        const h = Math.min(MAX_SLABS, data.rooms[i].count) * (SLAB_H + SLAB_GAP);
        return new THREE.Vector3(Math.cos(ang) * RADIUS, Math.max(0.3, h * 0.7), Math.sin(ang) * RADIUS);
      };
      const p0 = pos(ia), p1 = pos(ib);
      const mid = p0.clone().add(p1).multiplyScalar(0.5);
      mid.y += 1.2 + p0.distanceTo(p1) * 0.25;
      const curve = new THREE.QuadraticBezierCurve3(p0, mid, p1);
      const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(40));
      const col = (colors.get(a.a) ?? new THREE.Color("#888")).clone().lerp(colors.get(a.b) ?? new THREE.Color("#888"), 0.5);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.18 + 0.6 * (a.n / max) }));
      return [{ key: `${a.a}-${a.b}`, line }];
    });
  }, [data, colors]);
  useEffect(() => () => { for (const l of lines) { l.line.geometry.dispose(); (l.line.material as THREE.Material).dispose(); } }, [lines]);
  return (
    <>
      {lines.map((l) => (
        <primitive key={l.key} object={l.line} />
      ))}
    </>
  );
}

/** The core: particles rising in a slow helix; their number follows the links in the library. */
function Core({ links, color, reduce, budget }: { links: number; color: THREE.Color; reduce: boolean; budget: number }) {
  const pts = useRef<THREE.Points>(null);
  const count = Math.max(40, Math.min(budget, 60 + links * 6));
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const a = t * Math.PI * 22 + rand(i) * 0.6;
      const r = 0.18 + rand(i * 3) * 0.55 * (1 - t * 0.4);
      arr[i * 3] = Math.cos(a) * r;
      arr[i * 3 + 1] = t * 3.4;
      arr[i * 3 + 2] = Math.sin(a) * r;
    }
    g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    return g;
  }, [count]);
  useFrame((_, dt) => { if (pts.current && !reduce) pts.current.rotation.y += dt * 0.12; });
  return (
    <group>
      <points ref={pts} geometry={geo}>
        <pointsMaterial color={color} size={0.045} sizeAttenuation transparent opacity={0.85} depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      <pointLight position={[0, 1.4, 0]} color={color} intensity={4 + Math.min(10, links * 0.15)} distance={7} decay={1.6} />
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[0.5, 0.5, 0.04, 48]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.35} roughness={0.4} />
      </mesh>
    </group>
  );
}

function Rig({ reduce }: { reduce: boolean }) {
  const { camera, pointer, size } = useThree();
  const group = useRef(0);
  // The ring of rooms is wider than it is tall: step back on narrow canvases so no stack is cut off.
  const dist = 9.3 * Math.max(1, 1.12 / (size.width / Math.max(1, size.height)));
  useFrame((_, dt) => {
    group.current += reduce ? 0 : dt * 0.035;
    const a = group.current;
    const px = reduce ? 0 : pointer.x * 0.9, py = reduce ? 0 : pointer.y * 0.5;
    const target = new THREE.Vector3(Math.sin(a) * dist + px, dist * 0.5 + py, Math.cos(a) * dist);
    camera.position.lerp(target, Math.min(1, dt * 2.5));
    camera.lookAt(0, 0.9, 0);
  });
  return null;
}

export default function KnowledgeCore({ data, onOpen }: { data: CoreData; onOpen: (k: RoomKey) => void }) {
  const [ref, active] = useActive<HTMLDivElement>();
  // Room labels render into this empty, React-owned layer rather than inside the canvas wrapper:
  // drei's <Html> otherwise injects nodes into a div React manages, which made React's unmount
  // throw "removeChild: not a child" when leaving the page while the scene was still mounting.
  const labels = useRef<HTMLDivElement>(null!);
  const themeV = useThemeVersion();
  const [dprMax, setDprMax] = useState(1.75);
  const reduce = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const budget = lowPower() ? 220 : 700;
  const colors = useMemo(() => {
    const m = new Map<RoomKey, THREE.Color>();
    for (const r of ROOMS) m.set(r.key, new THREE.Color(cssColor(r.hue)));
    return m;
  }, [themeV]); // eslint-disable-line react-hooks/exhaustive-deps
  const accent = useMemo(() => new THREE.Color(cssColor("var(--accent)")), [themeV]); // eslint-disable-line react-hooks/exhaustive-deps
  const bg = useMemo(() => cssColor("var(--bg)"), [themeV]); // eslint-disable-line react-hooks/exhaustive-deps
  const dark = document.documentElement.classList.contains("dark");

  return (
    <div ref={ref} className="relative h-full w-full" aria-hidden>
      <Canvas frameloop={active ? "always" : "never"} dpr={[1, dprMax]} camera={{ position: [0, 4.3, 8.6], fov: 38 }} shadows={false}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}>
        <PerformanceMonitor onDecline={() => setDprMax(1)} />
        <AdaptiveDpr pixelated={false} />
        <fog attach="fog" args={[bg, 10, 24]} />
        <ambientLight intensity={dark ? 0.35 : 0.9} />
        <hemisphereLight args={[dark ? "#fff3df" : "#ffffff", dark ? "#101113" : "#cfc4ae", dark ? 0.5 : 0.8]} />
        <directionalLight position={[3, 7, 4]} intensity={dark ? 1.1 : 1.6} color="#fff0d8" />
        <Rig reduce={reduce} />
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.085, 0]}>
          <ringGeometry args={[RADIUS - 0.012, RADIUS + 0.012, 128]} />
          <meshBasicMaterial color={accent} transparent opacity={0.35} />
        </mesh>
        {data.rooms.map((r, i) => (
          <Stack key={r.key} room={r} index={i} total={data.rooms.length} color={colors.get(r.key)!} onOpen={onOpen} reduce={reduce} labels={labels} />
        ))}
        <Arcs data={data} colors={colors} />
        <Core links={data.links} color={accent} reduce={reduce} budget={budget} />
      </Canvas>
      <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden" />
    </div>
  );
}
