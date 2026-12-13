// INSIDE A BUILDING: one room at a time, an original low-poly interior in the style of the castle
// diorama. Stone walls with pilasters and a dado, a patterned floor (tiles, planks or many-coloured
// tiles, after the building's identity), ceiling beams, arched windows, a door toward each nearby
// room, a spiral stair when the building has other floors, furniture that follows the room's kind
// and one bookcase per shelf. Every object on a bookcase is a real document of that shelf (book,
// volume, scroll, painting, ledger, screen or recording, after its type and size): nothing in the
// room is decorative data. Click an object to select it; the page shows its card.
// Performance: only the current room exists; objects, tiles and stones are instanced (one mesh per
// object kind for the whole room); the loop runs only while visible; shadows only on capable hardware.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { AdaptiveDpr, Html, OrbitControls, PerformanceMonitor } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import type { ObjectKind, RoomData, ShelfItem } from "../lib/castle";
import { OBJECT_LABEL } from "../lib/castle";
import { lowPower, useActive, useThemeVersion } from "../lib/webgl";
import { cssColor } from "../lib/rooms";

export interface Passage { id: string; name: string; floor: number }
export interface InteriorProps {
  room: RoomData;
  selected: string | null;
  focusShelf: string | null;
  explore: boolean;
  doors: { left?: Passage; right?: Passage };
  stairs: { up?: Passage; down?: Passage };
  onSelect: (item: ShelfItem | null, shelf: string | null) => void;
  onFocusShelf: (shelf: string | null) => void;
  onGo: (room: Passage) => void;
}

const W = 12, D = 9, H = 4.6;                         // the room: x ∈ [-6, 6], z ∈ [-4.5, 4.5]
const CASE_W = 2.4, CASE_H = 3.0, CASE_D = 0.45, PER_ROW = 10, ROWS = 4;
const rand = (seed: number) => { const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; };

/** Where the bookcases stand: back wall first, then the side walls. Position + facing angle. */
const SLOTS: { x: number; z: number; rot: number }[] = [
  { x: -1.4, z: -D / 2 + 0.3, rot: 0 }, { x: 1.4, z: -D / 2 + 0.3, rot: 0 },
  { x: -4.2, z: -D / 2 + 0.3, rot: 0 }, { x: 4.2, z: -D / 2 + 0.3, rot: 0 },
  { x: -W / 2 + 0.3, z: -2.6, rot: Math.PI / 2 }, { x: W / 2 - 0.3, z: -2.6, rot: -Math.PI / 2 },
  { x: -W / 2 + 0.3, z: -0.1, rot: Math.PI / 2 }, { x: W / 2 - 0.3, z: -0.1, rot: -Math.PI / 2 },
];

// -- colours -------------------------------------------------------------------------------------
function usePalette(room: RoomData) {
  const v = useThemeVersion();
  const s = room.structure;
  return useMemo(() => {
    const dark = document.documentElement.classList.contains("dark");
    const night = new THREE.Color("#2c3552");
    const c = (hex: string) => dark ? new THREE.Color(hex).multiplyScalar(0.62).lerp(night, 0.18) : new THREE.Color(hex);
    const prim = c(s.primary_color), sec = c(s.secondary_color), acc = c(s.accent_color);
    const stone = c("#c9c0d6");
    const style = s.slug === "lavoro" ? "planks" : s.slug === "personale" ? "rug" : s.slug === "creativita" ? "mosaic"
      : s.building_type === "house" ? "planks" : "checker";
    return {
      dark, style, prim, sec, acc, gold: c("#d4ab62"), wood: c("#8f6a4f"), woodDark: c("#5f4535"), parchment: c("#ead9b0"),
      wall: stone.clone().lerp(prim, 0.55), wallDeep: stone.clone().lerp(prim, 0.35).multiplyScalar(0.86),
      floorA: prim.clone().lerp(c("#ffffff"), 0.15), floorB: acc.clone().lerp(prim, 0.45),
      glass: new THREE.Color(dark ? "#2f4677" : "#cfe8f2"), lamp: new THREE.Color("#ffcf7a"),
      bg: new THREE.Color(cssColor("var(--bg)")),
      leather: [c("#7a3b2e"), c("#2f4f46"), c("#3c4a6b"), c("#6b4a2b"), c("#7c6236"), c("#5a3550")],
    };
  }, [v, s.primary_color, s.secondary_color, s.accent_color, s.slug, s.building_type]); // eslint-disable-line react-hooks/exhaustive-deps
}
type Pal = ReturnType<typeof usePalette>;

const Std = ({ c, e, glow = 0, rough = 0.9, metal = 0, ...rest }: { c: THREE.Color; e?: THREE.Color; glow?: number; rough?: number; metal?: number } & Record<string, unknown>) =>
  <meshStandardMaterial color={c} roughness={rough} metalness={metal} flatShading emissive={e ?? c} emissiveIntensity={glow} {...rest} />;

/** Many boxes of the same shape: one instanced mesh. */
function Boxes({ items, size, color, colors, cast = true }: {
  items: [number, number, number, number?][]; size: [number, number, number]; color?: THREE.Color; colors?: THREE.Color[]; cast?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    items.forEach(([x, y, z, r = 0], i) => {
      m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, r), one);
      ref.current!.setMatrixAt(i, m);
      if (colors) ref.current!.setColorAt(i, colors[i % colors.length]);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
    if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true;
  }, [items, colors]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, items.length]} castShadow={cast} receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={colors ? undefined : color} roughness={0.92} flatShading />
    </instancedMesh>
  );
}

// -- the shell of the room ---------------------------------------------------------------------------
function Floor({ p }: { p: Pal }) {
  const { tiles, colors, size } = useMemo(() => {
    const t: [number, number, number][] = [], col: THREE.Color[] = [];
    if (p.style === "planks" || p.style === "rug") {
      const wood = [p.wood, p.wood.clone().multiplyScalar(0.9), p.wood.clone().lerp(p.prim, 0.2)];
      for (let i = 0; i < 30; i++) { t.push([0, -0.025, -D / 2 + 0.15 + i * 0.3]); col.push(wood[Math.floor(rand(i) * 3)]); }
      return { tiles: t, colors: col, size: [W, 0.05, 0.29] as [number, number, number] };
    }
    const mosaic = [p.acc, p.sec, p.floorA, p.gold, p.prim.clone().lerp(p.acc, 0.5)];
    for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) {
      t.push([-W / 2 + 0.5 + x, -0.025, -D / 2 + 0.5 + z]);
      col.push(p.style === "mosaic" ? mosaic[(x * 3 + z * 7 + Math.floor(rand(x * 13 + z) * 2)) % mosaic.length] : (x + z) % 2 ? p.floorB : p.floorA);
    }
    return { tiles: t, colors: col, size: [0.97, 0.05, 0.97] as [number, number, number] };
  }, [p]);
  return (
    <group>
      <mesh position={[0, -0.08, 0]} receiveShadow><boxGeometry args={[W + 0.6, 0.1, D + 0.6]} /><Std c={p.wallDeep} /></mesh>
      <Boxes items={tiles} size={size} colors={colors} cast={false} />
      {p.style === "rug" && (
        <group position={[0, 0.012, 0.8]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[5.4, 3.6]} /><Std c={p.acc} /></mesh>
          <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[4.8, 3.0]} /><Std c={p.prim.clone().lerp(p.acc, 0.35)} /></mesh>
          <mesh position={[0, 0.008, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 4]}><planeGeometry args={[1.2, 1.2]} /><Std c={p.gold} /></mesh>
        </group>
      )}
    </group>
  );
}

function ArchedWindow({ x, y, z, rot, p, w = 0.8, h = 1.0 }: { x: number; y: number; z: number; rot: number; p: Pal; w?: number; h?: number }) {
  return (
    <group position={[x, y, z]} rotation={[0, rot, 0]}>
      <mesh position={[0, 0, -0.02]}><boxGeometry args={[w + 0.24, h + 0.1, 0.06]} /><Std c={p.wallDeep} /></mesh>
      <mesh position={[0, h / 2 + 0.05, -0.02]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[w / 2 + 0.12, w / 2 + 0.12, 0.06, 14, 1, false, -Math.PI / 2, Math.PI]} /><Std c={p.wallDeep} /></mesh>
      <mesh><planeGeometry args={[w, h]} /><meshStandardMaterial color={p.glass} emissive={p.glass} emissiveIntensity={p.dark ? 0.35 : 0.65} /></mesh>
      <mesh position={[0, h / 2, 0]}><circleGeometry args={[w / 2, 14, 0, Math.PI]} /><meshStandardMaterial color={p.glass} emissive={p.glass} emissiveIntensity={p.dark ? 0.35 : 0.65} /></mesh>
      <mesh position={[0, 0.1, 0.01]}><boxGeometry args={[0.04, h + w / 2, 0.02]} /><Std c={p.woodDark} /></mesh>
      <mesh position={[0, 0.05, 0.01]}><boxGeometry args={[w, 0.04, 0.02]} /><Std c={p.woodDark} /></mesh>
    </group>
  );
}

function Shell({ p, windows }: { p: Pal; windows: boolean }) {
  const stones = useMemo(() => {
    const out: [number, number, number, number][] = [];
    for (let i = 0; i < 70; i++) {                         // a few protruding blocks: rough masonry
      const side = i % 3, y = 0.9 + rand(i * 7.1) * (H - 1.4);
      if (side === 0) out.push([-W / 2 + rand(i * 3.3) * W, y, -D / 2 + 0.02, 0]);
      else out.push([(side === 1 ? -1 : 1) * (W / 2 - 0.02), y, -D / 2 + rand(i * 5.9) * D, Math.PI / 2]);
    }
    return out;
  }, []);
  const pilasters = useMemo(() => {
    const out: [number, number, number, number][] = [];
    for (const x of [-W / 2 + 0.2, -2.8, 0, 2.8, W / 2 - 0.2]) out.push([x, H / 2, -D / 2 + 0.12, 0]);
    for (const z of [-D / 2 + 0.2, -1.35, 1.2, D / 2 - 0.2]) { out.push([-W / 2 + 0.12, H / 2, z, Math.PI / 2]); out.push([W / 2 - 0.12, H / 2, z, Math.PI / 2]); }
    return out;
  }, []);
  // beams stop short of the open front so they never hang in front of the camera
  const beams = useMemo(() => Array.from({ length: 4 }, (_, i) => [0, H - 0.18, -D / 2 + 0.9 + i * 1.6, 0] as [number, number, number, number]), []);
  return (
    <group>
      <mesh position={[0, H / 2, -D / 2 - 0.15]} receiveShadow><boxGeometry args={[W + 0.6, H, 0.3]} /><Std c={p.wall} /></mesh>
      <mesh position={[-W / 2 - 0.15, H / 2, 0]} receiveShadow><boxGeometry args={[0.3, H, D]} /><Std c={p.wall} /></mesh>
      <mesh position={[W / 2 + 0.15, H / 2, 0]} receiveShadow><boxGeometry args={[0.3, H, D]} /><Std c={p.wall} /></mesh>
      <Boxes items={stones} size={[0.5, 0.24, 0.06]} color={p.wallDeep} cast={false} />
      <Boxes items={pilasters} size={[0.34, H, 0.22]} color={p.wallDeep} />
      {/* dado and cornice */}
      <Boxes items={[[0, 0.45, -D / 2 + 0.03], [-W / 2 + 0.03, 0.45, 0, Math.PI / 2], [W / 2 - 0.03, 0.45, 0, Math.PI / 2]]} size={[W, 0.9, 0.05]} color={p.wallDeep.clone().multiplyScalar(0.92)} cast={false} />
      <Boxes items={[[0, H - 0.05, -D / 2 + 0.1], [-W / 2 + 0.1, H - 0.05, 0, Math.PI / 2], [W / 2 - 0.1, H - 0.05, 0, Math.PI / 2]]} size={[W, 0.12, 0.22]} color={p.wallDeep} cast={false} />
      {/* ceiling and beams */}
      <mesh position={[0, H + 0.05, 0]}><boxGeometry args={[W + 0.6, 0.1, D]} /><Std c={p.woodDark} /></mesh>
      <Boxes items={beams} size={[W, 0.26, 0.22]} color={p.wood} />
      <mesh position={[0, H - 0.34, -D / 4 + 0.4]} castShadow><boxGeometry args={[0.24, 0.2, D / 2 + 0.8]} /><Std c={p.woodDark} /></mesh>
      {windows && [-2.8, 0, 2.8].map((x) => <ArchedWindow key={x} x={x} y={3.2} z={-D / 2 + 0.01} rot={0} p={p} w={0.7} h={0.6} />)}
      {windows && [-1.35, 1.2].flatMap((z) => [
        <ArchedWindow key={`l${z}`} x={-W / 2 + 0.01} y={3.2} z={z} rot={Math.PI / 2} p={p} w={0.6} h={0.55} />,
        <ArchedWindow key={`r${z}`} x={W / 2 - 0.01} y={3.2} z={z} rot={-Math.PI / 2} p={p} w={0.6} h={0.55} />,
      ])}
    </group>
  );
}

/** A doorway toward a nearby room, with its name; click to walk through. */
function Door({ side, to, p, onGo, labels }: { side: -1 | 1; to: Passage; p: Pal; onGo: (r: Passage) => void; labels: RefObject<HTMLDivElement> }) {
  const [hover, setHover] = useState(false);
  const x = side * (W / 2 - 0.02), z = 2.3;
  return (
    <group position={[x, 0, z]} rotation={[0, -side * Math.PI / 2, 0]}>
      <mesh position={[0, 1.15, -0.03]}><boxGeometry args={[1.5, 2.3, 0.08]} /><Std c={p.wallDeep} /></mesh>
      <mesh position={[0, 2.3, -0.03]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.75, 0.75, 0.08, 14, 1, false, -Math.PI / 2, Math.PI]} /><Std c={p.wallDeep} /></mesh>
      <group onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = "pointer"; }}
        onPointerOut={() => { setHover(false); document.body.style.cursor = ""; }}
        onClick={(e) => { e.stopPropagation(); onGo(to); }}>
        <mesh position={[0, 1.05, 0.02]}><boxGeometry args={[1.1, 2.1, 0.06]} /><Std c={p.wood} e={p.gold} glow={hover ? 0.25 : 0} /></mesh>
        <mesh position={[0, 2.1, 0.02]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.55, 0.55, 0.06, 14, 1, false, -Math.PI / 2, Math.PI]} /><Std c={p.wood} e={p.gold} glow={hover ? 0.25 : 0} /></mesh>
        {[-0.28, 0.28].map((o) => <mesh key={o} position={[o, 1.2, 0.06]}><boxGeometry args={[0.4, 1.6, 0.02]} /><Std c={p.woodDark} /></mesh>)}
        <mesh position={[0.4, 1.05, 0.08]}><sphereGeometry args={[0.05, 8, 6]} /><Std c={p.gold} rough={0.4} metal={0.5} /></mesh>
      </group>
      <Html portal={labels} position={[0, 2.95, 0.1]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
        <div className={`whitespace-nowrap rounded-[6px] border border-line bg-surface/90 px-2.5 py-1 text-[12px] shadow-sm backdrop-blur transition-opacity ${hover ? "opacity-100" : "opacity-75"}`}>
          {side < 0 ? "← " : ""}{to.name}{side > 0 ? " →" : ""}
        </div>
      </Html>
    </group>
  );
}

/** A spiral stair in the front corner: up and/or down to the other floors. */
function Stairs({ up, down, p, onGo, labels }: { up?: Passage; down?: Passage; p: Pal; onGo: (r: Passage) => void; labels: RefObject<HTMLDivElement> }) {
  const steps = useMemo(() => Array.from({ length: 16 }, (_, i) => {
    const a = i * 0.42;
    return [Math.cos(a) * 0.5, 0.14 + i * (H - 0.4) / 16, Math.sin(a) * 0.5, -a] as [number, number, number, number];
  }), []);
  const go = (r?: Passage) => (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); if (r) onGo(r); };
  return (
    <group position={[W / 2 - 1.25, 0, D / 2 - 1.1]}>
      <mesh position={[0, H / 2, 0]} castShadow><cylinderGeometry args={[0.12, 0.14, H, 8]} /><Std c={p.wallDeep} /></mesh>
      <group onClick={go(up ?? down)} onPointerOver={() => { document.body.style.cursor = "pointer"; }} onPointerOut={() => { document.body.style.cursor = ""; }}>
        <Boxes items={steps} size={[1.0, 0.08, 0.38]} color={p.wood} />
      </group>
      {down && <mesh position={[0, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]} onClick={go(down)}><ringGeometry args={[0.2, 1.05, 18]} /><Std c={p.woodDark} /></mesh>}
      <Html portal={labels} position={[0, 2.4, 0]} center zIndexRange={[11, 0]}>
        <div className="flex flex-col gap-1">
          {up && <button onClick={() => onGo(up)} className="whitespace-nowrap rounded-[6px] border border-line bg-surface/92 px-2.5 py-1 text-[12px] shadow-sm backdrop-blur hover:border-accent hover:text-accent cursor-pointer">↑ Sali: {up.name}</button>}
          {down && <button onClick={() => onGo(down)} className="whitespace-nowrap rounded-[6px] border border-line bg-surface/92 px-2.5 py-1 text-[12px] shadow-sm backdrop-blur hover:border-accent hover:text-accent cursor-pointer">↓ Scendi: {down.name}</button>}
        </div>
      </Html>
    </group>
  );
}

// -- furniture, after the kind of room --------------------------------------------------------------
const Table = ({ x, z, w, d, p, h = 0.78 }: { x: number; z: number; w: number; d: number; p: Pal; h?: number }) => (
  <group position={[x, 0, z]}>
    <mesh position={[0, h, 0]} castShadow receiveShadow><boxGeometry args={[w, 0.08, d]} /><Std c={p.wood} /></mesh>
    <Boxes items={[[-w / 2 + 0.1, h / 2, -d / 2 + 0.1], [w / 2 - 0.1, h / 2, -d / 2 + 0.1], [-w / 2 + 0.1, h / 2, d / 2 - 0.1], [w / 2 - 0.1, h / 2, d / 2 - 0.1]]} size={[0.09, h, 0.09]} color={p.woodDark} />
  </group>
);
const Chair = ({ x, z, rot, p }: { x: number; z: number; rot: number; p: Pal }) => (
  <group position={[x, 0, z]} rotation={[0, rot, 0]}>
    <mesh position={[0, 0.46, 0]} castShadow><boxGeometry args={[0.44, 0.06, 0.44]} /><Std c={p.wood} /></mesh>
    <mesh position={[0, 0.82, -0.2]} castShadow><boxGeometry args={[0.44, 0.66, 0.05]} /><Std c={p.wood} /></mesh>
    <Boxes items={[[-0.18, 0.23, -0.18], [0.18, 0.23, -0.18], [-0.18, 0.23, 0.18], [0.18, 0.23, 0.18]]} size={[0.05, 0.46, 0.05]} color={p.woodDark} />
  </group>
);
const Lamp = ({ x, y, z, p }: { x: number; y: number; z: number; p: Pal }) => (
  <group position={[x, y, z]}>
    <mesh position={[0, 0.02, 0]}><cylinderGeometry args={[0.1, 0.12, 0.04, 8]} /><Std c={p.gold} rough={0.4} metal={0.5} /></mesh>
    <mesh position={[0, 0.2, 0]}><cylinderGeometry args={[0.015, 0.015, 0.36, 4]} /><Std c={p.gold} /></mesh>
    <mesh position={[0, 0.42, 0]}><coneGeometry args={[0.16, 0.18, 10, 1, true]} /><meshStandardMaterial color={p.acc} emissive={p.lamp} emissiveIntensity={0.5} side={THREE.DoubleSide} /></mesh>
    <mesh position={[0, 0.36, 0]}><sphereGeometry args={[0.05, 8, 6]} /><meshStandardMaterial color={p.lamp} emissive={p.lamp} emissiveIntensity={2} /></mesh>
    <pointLight position={[0, 0.4, 0]} color={p.lamp} intensity={p.dark ? 3.5 : 1.2} distance={4.5} decay={1.6} />
  </group>
);
const Armchair = ({ x, z, rot, p }: { x: number; z: number; rot: number; p: Pal }) => (
  <group position={[x, 0, z]} rotation={[0, rot, 0]}>
    <mesh position={[0, 0.3, 0]} castShadow><boxGeometry args={[0.9, 0.36, 0.8]} /><Std c={p.acc} /></mesh>
    <mesh position={[0, 0.75, -0.34]} castShadow><boxGeometry args={[0.9, 0.7, 0.16]} /><Std c={p.acc} /></mesh>
    {[-1, 1].map((s) => <mesh key={s} position={[s * 0.42, 0.56, 0]} castShadow><boxGeometry args={[0.14, 0.28, 0.8]} /><Std c={p.acc.clone().multiplyScalar(0.85)} /></mesh>)}
  </group>
);
const Candle = ({ x, y, z, p }: { x: number; y: number; z: number; p: Pal }) => (
  <group position={[x, y, z]}>
    <mesh position={[0, 0.08, 0]}><cylinderGeometry args={[0.035, 0.035, 0.16, 8]} /><Std c={p.parchment} /></mesh>
    <mesh position={[0, 0.19, 0]}><coneGeometry args={[0.02, 0.06, 6]} /><meshStandardMaterial color={p.lamp} emissive={p.lamp} emissiveIntensity={3} /></mesh>
    <pointLight position={[0, 0.25, 0]} color={p.lamp} intensity={p.dark ? 1.6 : 0.5} distance={2.5} decay={1.8} />
  </group>
);
const Plant = ({ x, z, p }: { x: number; z: number; p: Pal }) => (
  <group position={[x, 0, z]}>
    <mesh position={[0, 0.22, 0]} castShadow><cylinderGeometry args={[0.2, 0.15, 0.44, 8]} /><Std c={p.sec} /></mesh>
    <mesh position={[0, 0.75, 0]} castShadow><icosahedronGeometry args={[0.38, 0]} /><Std c={new THREE.Color(p.dark ? "#3f5a40" : "#7aa36b")} /></mesh>
  </group>
);
const Easel = ({ x, z, rot, p, c }: { x: number; z: number; rot: number; p: Pal; c: THREE.Color }) => (
  <group position={[x, 0, z]} rotation={[0, rot, 0]}>
    {[-0.3, 0.3].map((o) => <mesh key={o} position={[o, 0.85, 0]} rotation={[0.12, 0, o > 0 ? -0.1 : 0.1]} castShadow><boxGeometry args={[0.05, 1.7, 0.05]} /><Std c={p.wood} /></mesh>)}
    <mesh position={[0, 0.8, -0.28]} rotation={[-0.35, 0, 0]}><boxGeometry args={[0.05, 1.6, 0.05]} /><Std c={p.wood} /></mesh>
    <mesh position={[0, 1.25, 0.1]} rotation={[0.12, 0, 0]} castShadow><boxGeometry args={[0.9, 0.7, 0.04]} /><Std c={p.parchment} /></mesh>
    <mesh position={[0, 1.25, 0.125]} rotation={[0.12, 0, 0]}><planeGeometry args={[0.7, 0.5]} /><Std c={c} /></mesh>
  </group>
);

function Furniture({ kind, p }: { kind: string; p: Pal }) {
  const book = (x: number, z: number, r = 0) => (
    <group position={[x, 0.83, z]} rotation={[0, r, 0]}>
      <mesh position={[-0.13, 0, 0]} rotation={[0, 0, 0.08]}><boxGeometry args={[0.26, 0.02, 0.34]} /><Std c={p.parchment} /></mesh>
      <mesh position={[0.13, 0, 0]} rotation={[0, 0, -0.08]}><boxGeometry args={[0.26, 0.02, 0.34]} /><Std c={p.parchment} /></mesh>
    </group>
  );
  const chairsAround = (n: number, w: number, d: number, z0 = 0.9) => {
    const out: ReactNode[] = [];
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (w / (n - 1 || 1)) * i;
      out.push(<Chair key={`a${i}`} x={x} z={z0 - d / 2 - 0.45} rot={0} p={p} />);
      out.push(<Chair key={`b${i}`} x={x} z={z0 + d / 2 + 0.45} rot={Math.PI} p={p} />);
    }
    return out;
  };
  switch (kind) {
    case "office": case "meeting":
      return (
        <group>
          <Table x={0} z={0.9} w={3.6} d={1.4} p={p} />
          {chairsAround(kind === "meeting" ? 3 : 2, kind === "meeting" ? 2.6 : 1.6, 1.4)}
          <mesh position={[0.9, 1.0, 0.6]}><boxGeometry args={[0.6, 0.38, 0.03]} /><meshStandardMaterial color="#222a33" emissive={p.acc} emissiveIntensity={0.35} /></mesh>
          <mesh position={[0.9, 0.86, 0.66]}><boxGeometry args={[0.06, 0.12, 0.06]} /><Std c={p.woodDark} /></mesh>
          <Lamp x={-1.3} y={0.82} z={0.9} p={p} />
          {book(-0.4, 0.9)}
          <Plant x={-4.6} z={3.4} p={p} />
        </group>
      );
    case "lab":
      return (
        <group>
          <Table x={0} z={0.9} w={3.8} d={1.2} p={p} h={0.92} />
          {[[-1.3, p.acc], [-0.9, p.sec], [-0.5, p.gold], [0.6, p.acc], [1.1, p.prim]].map(([x, c], i) => (
            <group key={i} position={[x as number, 0.96, 0.8 + (i % 2) * 0.2]}>
              <mesh position={[0, 0.12, 0]}><cylinderGeometry args={[0.05, 0.08, 0.24, 8]} /><meshStandardMaterial color={c as THREE.Color} transparent opacity={0.8} emissive={c as THREE.Color} emissiveIntensity={0.4} /></mesh>
            </group>
          ))}
          <mesh position={[1.6, 1.25, 0.8]} castShadow><boxGeometry args={[0.5, 0.6, 0.4]} /><Std c={p.woodDark} /></mesh>
          <Chair x={0} z={2.1} rot={Math.PI} p={p} />
          <Lamp x={-1.7} y={0.96} z={1.2} p={p} />
        </group>
      );
    case "atelier": case "gallery":
      return (
        <group>
          <Easel x={-1.6} z={1.0} rot={0.3} p={p} c={p.acc} />
          <Easel x={1.6} z={1.2} rot={-0.3} p={p} c={p.sec} />
          {kind === "atelier" ? (
            <>
              <Table x={0} z={2.4} w={2.2} d={0.9} p={p} />
              {[p.acc, p.sec, p.gold, p.prim].map((c, i) => <mesh key={i} position={[-0.6 + i * 0.4, 0.88, 2.4]}><cylinderGeometry args={[0.08, 0.08, 0.14, 8]} /><Std c={c} /></mesh>)}
              <Lamp x={0.9} y={0.82} z={2.3} p={p} />
            </>
          ) : (
            <mesh position={[0, 0.25, 2.3]} castShadow><boxGeometry args={[2.4, 0.18, 0.6]} /><Std c={p.wood} /></mesh>
          )}
          <Plant x={-4.6} z={3.4} p={p} />
        </group>
      );
    case "writing":
      return (
        <group>
          <Table x={0} z={1.2} w={2.0} d={1.0} p={p} />
          <Chair x={0} z={2.05} rot={Math.PI} p={p} />
          {book(0, 1.15)}
          <mesh position={[0.6, 0.9, 1.0]} rotation={[0.2, 0, -0.5]}><coneGeometry args={[0.02, 0.32, 5]} /><Std c={p.parchment} /></mesh>
          <Candle x={-0.7} y={0.82} z={1.0} p={p} />
          <Lamp x={0.75} y={0.82} z={1.3} p={p} />
        </group>
      );
    case "reflection":
      return (
        <group>
          <Armchair x={-1.0} z={1.2} rot={0.5} p={p} />
          <Armchair x={1.0} z={1.2} rot={-0.5} p={p} />
          <mesh position={[0, 0.5, 0.55]} castShadow><cylinderGeometry args={[0.45, 0.4, 0.06, 12]} /><Std c={p.wood} /></mesh>
          <mesh position={[0, 0.25, 0.55]}><cylinderGeometry args={[0.06, 0.08, 0.5, 6]} /><Std c={p.woodDark} /></mesh>
          <Candle x={-0.12} y={0.53} z={0.5} p={p} />
          <Candle x={0.14} y={0.53} z={0.62} p={p} />
          <Plant x={-4.6} z={3.2} p={p} />
          <Plant x={3.4} z={3.6} p={p} />
        </group>
      );
    case "archive":
      return (
        <group>
          <Table x={0} z={1.0} w={3.0} d={1.2} p={p} />
          {[-1.6, 1.6].map((x) => (
            <group key={x} position={[x * 1.9, 0, 2.6]}>
              <mesh position={[0, 0.65, 0]} castShadow><boxGeometry args={[1.0, 1.3, 0.6]} /><Std c={p.wood} /></mesh>
              {[0.3, 0.65, 1.0].map((y) => <mesh key={y} position={[0, y, 0.31]}><boxGeometry args={[0.8, 0.26, 0.02]} /><Std c={p.woodDark} /></mesh>)}
            </group>
          ))}
          <Chair x={-0.6} z={1.95} rot={Math.PI} p={p} />
          <Lamp x={0.9} y={0.82} z={0.9} p={p} />
          {book(-0.3, 0.95)}
        </group>
      );
    default:                                   // library, reading, study, hall
      return (
        <group>
          <Table x={0} z={1.0} w={3.4} d={1.2} p={p} />
          {chairsAround(2, 1.8, 1.2, 1.0)}
          <Lamp x={-1.2} y={0.82} z={1.0} p={p} />
          <Lamp x={1.2} y={0.82} z={1.0} p={p} />
          {book(0.1, 1.0, 0.2)}
          {kind === "study" && (
            <group position={[-4.3, 0, 3.0]}>
              <mesh position={[0, 0.45, 0]}><cylinderGeometry args={[0.05, 0.2, 0.9, 6]} /><Std c={p.woodDark} /></mesh>
              <mesh position={[0, 1.15, 0]} castShadow><icosahedronGeometry args={[0.32, 1]} /><Std c={p.acc} /></mesh>
            </group>
          )}
          {kind === "reading" && <Armchair x={-4.2} z={2.8} rot={0.7} p={p} />}
          {kind !== "study" && kind !== "reading" && <Plant x={-4.6} z={3.4} p={p} />}
        </group>
      );
  }
}

// -- bookcases and the documents on them -------------------------------------------------------------
interface Placed { item: ShelfItem; shelf: string; m: THREE.Matrix4; color: THREE.Color; pos: THREE.Vector3 }
const KINDS: ObjectKind[] = ["book", "volume", "scroll", "painting", "ledger", "screen", "audio"];

function objectGeometry(k: ObjectKind): ReactNode {
  switch (k) {
    case "book": return <boxGeometry args={[0.13, 0.46, 0.32]} />;
    case "volume": return <boxGeometry args={[0.19, 0.56, 0.38]} />;
    case "scroll": return <cylinderGeometry args={[0.065, 0.065, 0.36, 8]} />;
    case "painting": return <boxGeometry args={[0.2, 0.26, 0.04]} />;
    case "ledger": return <boxGeometry args={[0.19, 0.07, 0.3]} />;
    case "screen": return <boxGeometry args={[0.19, 0.14, 0.03]} />;
    case "audio": return <cylinderGeometry args={[0.09, 0.09, 0.02, 16]} />;
  }
}

/** Matrix of an object in a bookcase's local slot (row, column). */
function localMatrix(k: ObjectKind, row: number, col: number, seed: number) {
  const x = -CASE_W / 2 + 0.2 + col * 0.22, base = 0.17 + row * 0.7;
  const p = new THREE.Vector3(x, base, 0.02), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(1, 1, 1);
  const jitter = (rand(seed) - 0.5);
  switch (k) {
    case "book": s.y = 0.85 + rand(seed * 3) * 0.3; p.y += 0.23 * s.y; if (rand(seed * 5) > 0.86) e.z = 0.12; break;
    case "volume": p.y += 0.28; break;
    case "scroll": p.y += 0.07 + (col % 2) * 0.0; e.x = Math.PI / 2; e.y = jitter * 0.2; break;
    case "painting": p.y += 0.13; p.z = 0.1; e.x = -0.12; break;
    case "ledger": p.y += 0.035; e.y = jitter * 0.15; break;
    case "screen": p.y += 0.1; p.z = 0.1; e.x = -0.08; break;
    case "audio": p.y += 0.09; p.z = 0.05; e.x = Math.PI / 2; break;
  }
  return new THREE.Matrix4().compose(p, q.setFromEuler(e), s);
}

function objectColor(item: ShelfItem, p: Pal): THREE.Color {
  const h = hash(item.id);
  switch (item.object) {
    case "scroll": return p.parchment.clone().lerp(p.gold, h * 0.3);
    case "painting": return [p.acc, p.sec, p.gold, p.prim][Math.floor(h * 4)].clone();
    case "screen": return p.acc.clone();
    case "audio": return new THREE.Color("#2a2a30").lerp(p.acc, h * 0.25);
    case "ledger": return p.leather[Math.floor(h * p.leather.length)].clone().lerp(p.sec, 0.15);
    default: {
      const pool = [...p.leather, p.acc, p.sec, p.acc.clone().lerp(p.prim, 0.4)];
      return pool[Math.floor(h * pool.length)].clone();
    }
  }
}

function Bookcase({ slot, p, name, count, shown, focused, onFocus, labels }: {
  slot: (typeof SLOTS)[number]; p: Pal; name: string; count: number; shown: number; focused: boolean;
  onFocus: () => void; labels: RefObject<HTMLDivElement>;
}) {
  const boards = useMemo(() => Array.from({ length: ROWS + 1 }, (_, i) => [0, 0.12 + i * 0.7, 0] as [number, number, number]), []);
  return (
    <group position={[slot.x, 0, slot.z]} rotation={[0, slot.rot, 0]}>
      <mesh position={[0, CASE_H / 2, -CASE_D / 2 + 0.03]} receiveShadow><boxGeometry args={[CASE_W, CASE_H, 0.05]} /><Std c={p.woodDark} /></mesh>
      {[-1, 1].map((s) => <mesh key={s} position={[s * (CASE_W / 2 - 0.04), CASE_H / 2, 0]} castShadow receiveShadow><boxGeometry args={[0.08, CASE_H, CASE_D]} /><Std c={p.wood} /></mesh>)}
      <Boxes items={boards} size={[CASE_W - 0.08, 0.05, CASE_D]} color={p.wood} />
      {focused && <pointLight position={[0, CASE_H * 0.62, 1.3]} color={p.lamp} intensity={p.dark ? 3 : 0.9} distance={4.5} decay={1.5} />}
      <mesh position={[0, CASE_H + 0.08, 0.02]} castShadow><boxGeometry args={[CASE_W + 0.16, 0.16, CASE_D + 0.08]} /><Std c={p.wood} e={p.gold} glow={focused ? 0.25 : 0} /></mesh>
      {/* brass plate */}
      <mesh position={[0, CASE_H - 0.1, CASE_D / 2 + 0.01]}><boxGeometry args={[0.7, 0.14, 0.02]} /><Std c={p.gold} rough={0.4} metal={0.5} e={p.gold} glow={focused ? 0.5 : 0.05} /></mesh>
      <Html portal={labels} position={[0, CASE_H + 0.45, 0]} center zIndexRange={[11, 0]}>
        <button onClick={onFocus} title={`Avvicinati allo scaffale «${name}»`}
          className={`max-w-[11rem] truncate whitespace-nowrap rounded-[6px] border bg-surface/92 px-2.5 py-1 text-[12px] shadow-sm backdrop-blur transition-colors cursor-pointer ${focused ? "border-accent text-accent" : "border-line text-fg hover:border-accent"}`}>
          {name} <span className="text-subtle tnum">{count > shown ? `${shown}/${count}` : count}</span>
        </button>
      </Html>
    </group>
  );
}

/** Every object of the room: one instanced mesh per kind; picking maps the instance back to the document. */
function Objects({ placed, p, selected, onSelect, setHover }: {
  placed: Placed[]; p: Pal; selected: string | null;
  onSelect: (pl: Placed) => void; setHover: (pl: Placed | null) => void;
}) {
  const groups = useMemo(() => {
    const out: Record<string, Placed[]> = {};
    for (const pl of placed) (out[pl.item.object] ??= []).push(pl);
    return out;
  }, [placed]);
  return (
    <group>
      {KINDS.filter((k) => groups[k]?.length).map((k) => (
        <KindMesh key={k} kind={k} list={groups[k]} p={p} selected={selected} onSelect={onSelect} setHover={setHover} />
      ))}
    </group>
  );
}

function KindMesh({ kind, list, p, selected, onSelect, setHover }: {
  kind: ObjectKind; list: Placed[]; p: Pal; selected: string | null;
  onSelect: (pl: Placed) => void; setHover: (pl: Placed | null) => void;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const m = ref.current!, c = new THREE.Color(), out = new THREE.Matrix4(), push = new THREE.Matrix4();
    list.forEach((pl, i) => {
      const sel = pl.item.id === selected;
      // the selected object is pulled a little out of the shelf
      out.copy(pl.m);
      if (sel) { push.makeTranslation(0, 0, 0.16); out.multiply(push); }
      m.setMatrixAt(i, out);
      m.setColorAt(i, sel ? c.copy(pl.color).lerp(p.gold, 0.55) : pl.color);
    });
    m.count = list.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }, [list, selected, p]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, Math.max(1, list.length)]} castShadow receiveShadow
      onClick={(e) => { e.stopPropagation(); if (e.instanceId !== undefined) onSelect(list[e.instanceId]); }}
      onPointerMove={(e) => { e.stopPropagation(); if (e.instanceId !== undefined) { setHover(list[e.instanceId]); document.body.style.cursor = "pointer"; } }}
      onPointerOut={() => { setHover(null); document.body.style.cursor = ""; }}>
      {objectGeometry(kind)}
      <meshStandardMaterial roughness={kind === "screen" ? 0.3 : 0.85} flatShading
        emissive={kind === "screen" ? p.acc : new THREE.Color("#000")} emissiveIntensity={kind === "screen" ? 0.6 : 0} />
    </instancedMesh>
  );
}

// -- camera -------------------------------------------------------------------------------------------
const HOME = { pos: new THREE.Vector3(0, 2.75, 9.4), look: new THREE.Vector3(0, 1.75, -1) };
const ENTRY = new THREE.Vector3(0, 1.8, 15);

function slotView(i: number) {
  const s = SLOTS[i];
  const n = new THREE.Vector3(Math.sin(s.rot), 0, Math.cos(s.rot));         // the bookcase faces +z locally
  const look = new THREE.Vector3(s.x, 1.55, s.z).add(n.clone().multiplyScalar(0.2));
  return { pos: look.clone().add(n.multiplyScalar(3.4)).add(new THREE.Vector3(0, 0.35, 0)), look };
}

function Rig({ target, controls, reduce, entryKey }: {
  target: { pos: THREE.Vector3; look: THREE.Vector3 }; controls: RefObject<OrbitControlsImpl | null>; reduce: boolean; entryKey: string;
}) {
  const { camera } = useThree();
  const anim = useRef<{ t: number; from: { pos: THREE.Vector3; look: THREE.Vector3 }; to: typeof target; dur: number } | null>(null);
  // entering a room: from the doorway in front of it
  useEffect(() => {
    if (reduce) { camera.position.copy(HOME.pos); controls.current?.target.copy(HOME.look); return; }
    camera.position.copy(ENTRY);
    controls.current?.target.copy(HOME.look);
    anim.current = { t: 0, from: { pos: ENTRY.clone(), look: HOME.look.clone() }, to: { pos: target.pos.clone(), look: target.look.clone() }, dur: 0.9 };
  }, [entryKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const from = { pos: camera.position.clone(), look: controls.current?.target.clone() ?? HOME.look.clone() };
    if (reduce) { camera.position.copy(target.pos); controls.current?.target.copy(target.look); return; }
    anim.current = { t: 0, from, to: { pos: target.pos.clone(), look: target.look.clone() }, dur: 0.75 };
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame((_, dt) => {
    const a = anim.current;
    if (!a) return;
    a.t = Math.min(1, a.t + dt / a.dur);
    const e = 1 - Math.pow(1 - a.t, 3);
    camera.position.lerpVectors(a.from.pos, a.to.pos, e);
    const look = a.from.look.clone().lerp(a.to.look, e);
    controls.current?.target.copy(look);
    camera.lookAt(look);
    if (a.t >= 1) anim.current = null;
  });
  return null;
}

/** Exploration: walk with WASD / arrows inside the room (camera and target move together). */
function Walk({ on, controls }: { on: boolean; controls: RefObject<OrbitControlsImpl | null> }) {
  const { camera } = useThree();
  const keys = useRef(new Set<string>());
  useEffect(() => {
    if (!on) return;
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true]")) return;
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(e.key.toLowerCase())) { keys.current.add(e.key.toLowerCase()); e.preventDefault(); }
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); keys.current.clear(); };
  }, [on]);
  useFrame((_, dt) => {
    if (!on || !keys.current.size || !controls.current) return;
    const k = keys.current, f = new THREE.Vector3(), r = new THREE.Vector3();
    camera.getWorldDirection(f); f.y = 0; f.normalize(); r.crossVectors(f, new THREE.Vector3(0, 1, 0));
    const mv = new THREE.Vector3();
    if (k.has("w") || k.has("arrowup")) mv.add(f);
    if (k.has("s") || k.has("arrowdown")) mv.sub(f);
    if (k.has("d") || k.has("arrowright")) mv.add(r);
    if (k.has("a") || k.has("arrowleft")) mv.sub(r);
    if (!mv.lengthSq()) return;
    mv.normalize().multiplyScalar(dt * 3.2);
    const t = controls.current.target;
    const nx = THREE.MathUtils.clamp(t.x + mv.x, -W / 2 + 1.2, W / 2 - 1.2), nz = THREE.MathUtils.clamp(t.z + mv.z, -D / 2 + 1.2, D / 2 + 1);
    const dx = nx - t.x, dz = nz - t.z;
    t.x = nx; t.z = nz;
    camera.position.x += dx; camera.position.z += dz;
  });
  return null;
}

// -- the room ------------------------------------------------------------------------------------------
export default function Interior3D({ room, selected, focusShelf, explore, doors, stairs, onSelect, onFocusShelf, onGo }: InteriorProps) {
  const [wrap, active] = useActive<HTMLDivElement>();
  const labels = useRef<HTMLDivElement>(null!);
  const controls = useRef<OrbitControlsImpl | null>(null);
  const p = usePalette(room);
  const weak = useMemo(() => lowPower(), []);
  const [quality, setQuality] = useState<"high" | "low">(weak ? "low" : "high");
  const reduce = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const [hover, setHover] = useState<Placed | null>(null);
  const [fade, setFade] = useState(true);
  useEffect(() => { setFade(true); const t = setTimeout(() => setFade(false), 40); return () => clearTimeout(t); }, [room.room.id, room.structure.slug]);
  useEffect(() => () => { document.body.style.cursor = ""; }, []);

  const shelves = room.shelves.slice(0, SLOTS.length);
  const placed = useMemo(() => {
    const out: Placed[] = [];
    shelves.forEach((sh, si) => {
      const slot = SLOTS[si];
      const base = new THREE.Matrix4().compose(new THREE.Vector3(slot.x, 0, slot.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), slot.rot), new THREE.Vector3(1, 1, 1));
      sh.items.slice(0, PER_ROW * ROWS).forEach((item, i) => {
        const row = ROWS - 1 - Math.floor(i / PER_ROW), col = i % PER_ROW;       // fill from the top shelf, at eye level first
        const m = base.clone().multiply(localMatrix(item.object, row, col, hash(item.id) * 1000));
        out.push({ item, shelf: sh.id, m, color: objectColor(item, p), pos: new THREE.Vector3().setFromMatrixPosition(m) });
      });
    });
    return out;
  }, [shelves, p]);

  const target = useMemo(() => {
    const i = focusShelf ? shelves.findIndex((s) => s.id === focusShelf) : -1;
    return i >= 0 ? slotView(i) : HOME;
  }, [focusShelf, shelves]);

  const selectedPos = useMemo(() => placed.find((pl) => pl.item.id === selected)?.pos ?? null, [placed, selected]);
  const pick = useCallback((pl: Placed) => onSelect(pl.item, pl.shelf), [onSelect]);

  return (
    <div ref={wrap} className="relative h-full w-full">
      <Canvas frameloop={active ? "always" : "never"} dpr={[1, quality === "high" ? 1.75 : 1]} shadows={quality === "high"}
        camera={{ position: ENTRY.toArray(), fov: 50, near: 0.1, far: 80 }}
        gl={{ antialias: quality === "high", alpha: true, powerPreference: weak ? "low-power" : "default" }}
        onPointerMissed={() => onSelect(null, null)}>
        <PerformanceMonitor onDecline={() => setQuality("low")} />
        <AdaptiveDpr pixelated={false} />
        <color attach="background" args={[p.bg]} />
        <fog attach="fog" args={[p.bg, 16, 34]} />
        <hemisphereLight args={[p.dark ? "#7d8fb5" : "#fff4e6", p.dark ? "#1c1a20" : "#c9b8a6", p.dark ? 0.45 : room.structure.slug === "personale" ? 0.85 : 1.05]} />
        <ambientLight intensity={p.dark ? 0.18 : 0.3} />
        <directionalLight position={[-3, 8, 6]} intensity={p.dark ? 0.35 : 1.3} color={p.dark ? "#9fb2dd" : "#fff0da"} castShadow={quality === "high"}
          shadow-mapSize={[1024, 1024]} shadow-camera-left={-8} shadow-camera-right={8} shadow-camera-top={8} shadow-camera-bottom={-8} shadow-bias={-0.0005} />
        <pointLight position={[0, H - 0.6, 0.5]} color={p.lamp} intensity={p.dark ? 6 : 2} distance={12} decay={1.4} />
        <Shell p={p} windows />
        <Floor p={p} />
        <Furniture kind={room.room.kind} p={p} />
        {shelves.map((sh, i) => (
          <Bookcase key={sh.id} slot={SLOTS[i]} p={p} name={sh.name} count={sh.count} shown={Math.min(sh.items.length, PER_ROW * ROWS)}
            focused={focusShelf === sh.id} onFocus={() => onFocusShelf(focusShelf === sh.id ? null : sh.id)} labels={labels} />
        ))}
        <Objects placed={placed} p={p} selected={selected} onSelect={pick} setHover={setHover} />
        {selectedPos && (
          <mesh position={[selectedPos.x, selectedPos.y + 0.45, selectedPos.z]}>
            <coneGeometry args={[0.07, 0.16, 4]} />
            <meshStandardMaterial color={p.gold} emissive={p.gold} emissiveIntensity={0.8} />
          </mesh>
        )}
        {doors.left && <Door side={-1} to={doors.left} p={p} onGo={onGo} labels={labels} />}
        {doors.right && <Door side={1} to={doors.right} p={p} onGo={onGo} labels={labels} />}
        {(stairs.up || stairs.down) && <Stairs up={stairs.up} down={stairs.down} p={p} onGo={onGo} labels={labels} />}
        {hover && (
          <Html portal={labels} position={[hover.pos.x, hover.pos.y + 0.55, hover.pos.z]} center zIndexRange={[12, 0]} style={{ pointerEvents: "none" }}>
            <div className="max-w-[16rem] rounded-[6px] border border-line bg-surface/95 px-2.5 py-1.5 shadow-sm backdrop-blur">
              <div className="truncate font-read text-[13.5px] font-medium">{hover.item.title}</div>
              <div className="text-[11px] text-subtle">{OBJECT_LABEL[hover.item.object]}{hover.item.category ? `, ${hover.item.category}` : ""}</div>
            </div>
          </Html>
        )}
        <OrbitControls ref={controls} enablePan={false} enableDamping dampingFactor={0.1}
          minDistance={2.2} maxDistance={explore ? 14 : 12.5} minPolarAngle={0.75} maxPolarAngle={1.62}
          minAzimuthAngle={explore ? -1.4 : -0.85} maxAzimuthAngle={explore ? 1.4 : 0.85} />
        <Rig target={target} controls={controls} reduce={reduce} entryKey={`${room.structure.slug}/${room.room.id}`} />
        <Walk on={explore} controls={controls} />
      </Canvas>
      <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden [&_button]:pointer-events-auto" />
      <div aria-hidden className={`pointer-events-none absolute inset-0 bg-bg transition-opacity duration-500 ${fade ? "opacity-100" : "opacity-0"}`} />
    </div>
  );
}
