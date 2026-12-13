// THE CASTLE: the home of SELF CASTLE, an original low-poly castle in a terraced diorama
// (warm sand, rose rock, a river and a stone bridge, cream trees), after the reference image.
// Four towers stand at the corners of the curtain wall, one per tower of the archive; the keep
// in the middle is the Great Archive. The height of a tower's lit band, the number of lit windows
// and the label come from real counts: nothing in the scene is decorative data.
// Interaction: limited orbit and zoom, hover to read a tower, click to fly in and open it.
// Performance: flat-shaded low-poly geometry, instanced merlons/trees/rocks/windows, render loop
// only while visible, adaptive resolution, shadows only on capable hardware. No WebGL → SVG fallback.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { AdaptiveDpr, Html, OrbitControls, PerformanceMonitor } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import type { TowerKey } from "../lib/api";
import { TOWERS } from "../lib/towers";
import { cssColor } from "../lib/rooms";
import { lowPower, useActive, useThemeVersion } from "../lib/webgl";

export interface CastleTower { key: TowerKey; name: string; count: number; last: string | null }
export interface CastleData { towers: CastleTower[]; total: number }
export interface CastleHandle { pick: (clientX: number, clientY: number) => TowerKey | "keep" | null; reset: () => void }

const R = 3.7;                                    // half side of the curtain wall
const PLACES: Record<TowerKey, [number, number]> = {
  cultura: [-R, -R], lavoro: [R, -R], creativita: [R, R], personale: [-R, R],
};
const HEIGHT: Record<TowerKey, number> = { cultura: 5.4, lavoro: 4.8, creativita: 5.0, personale: 4.4 };
const rand = (seed: number) => { const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
const pal = (v: string) => new THREE.Color(cssColor(v));

type Pal = ReturnType<typeof usePalette>;
// Scene colours follow the reference diorama: warm sand, rose rock, lavender stone, orange tiles,
// turquoise water, cream low-poly trees. At night the same colours are dimmed toward blue.
const DAY = {
  sand: "#ecd7a3", sandDeep: "#dcbf86", rock: "#dfb9c2", rockDeep: "#c99fb0", stone: "#b9b0cc", stoneLight: "#d3cbe0",
  roof: "#e2804f", roofDeep: "#c9683d", water: "#84cfdb", crown: "#f1dda3", crownDeep: "#dfc07a", trunk: "#c98d92",
  path: "#d9d1dc", wood: "#a3765c", gold: "#d4ab62", grass: "#e4d290",
};
function usePalette() {
  const v = useThemeVersion();
  return useMemo(() => {
    const dark = document.documentElement.classList.contains("dark");
    const night = new THREE.Color("#2c3552");
    const c = (hex: string) => dark ? new THREE.Color(hex).multiplyScalar(0.5).lerp(night, 0.28) : new THREE.Color(hex);
    const out = Object.fromEntries(Object.entries(DAY).map(([k, h]) => [k, c(h)])) as Record<keyof typeof DAY, THREE.Color>;
    return {
      dark, ...out,
      // kept names used by the rest of the scene
      ivory: out.stoneLight, terracotta: out.roof, sky: pal("var(--bg)"),
      window: new THREE.Color(dark ? "#ffcf7a" : "#5b4f63"),
    };
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Battlements along a polyline, one instanced mesh for the whole castle. */
function Merlons({ segments, y, color }: { segments: [number, number, number, number][]; y: number; color: THREE.Color }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const spots = useMemo(() => {
    const out: [number, number, number][] = [];
    for (const [x1, z1, x2, z2] of segments) {
      const len = Math.hypot(x2 - x1, z2 - z1), n = Math.floor(len / 0.55);
      const ang = Math.atan2(z2 - z1, x2 - x1);
      for (let i = 1; i < n; i += 2) out.push([x1 + ((x2 - x1) * i) / n, z1 + ((z2 - z1) * i) / n, -ang]);
    }
    return out;
  }, [segments]);
  useEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    spots.forEach(([x, z, a], i) => {
      m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a), new THREE.Vector3(1, 1, 1));
      ref.current!.setMatrixAt(i, m);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
  }, [spots, y]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, spots.length]} castShadow receiveShadow>
      <boxGeometry args={[0.32, 0.32, 0.36]} />
      <meshStandardMaterial color={color} roughness={0.9} flatShading />
    </instancedMesh>
  );
}

/** Where the towers stand: two of them on high rose-rock mounds, as in a terraced diorama. */
const BASE: Record<TowerKey, number> = { cultura: 2.7, lavoro: 1.32, creativita: 2.45, personale: 1.32 };
const Y0 = 1.32; // the castle courtyard

/** A cluster of faceted rocks, one instanced mesh. */
function Rocks({ spots, color }: { spots: [number, number, number, number][]; color: THREE.Color }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    spots.forEach(([x, y, z, s], i) => {
      m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rand(i + 1) * 3, rand(i + 2) * 3, rand(i + 4))), new THREE.Vector3(s, s * 0.75, s));
      ref.current!.setMatrixAt(i, m);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
  }, [spots]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, spots.length]} castShadow receiveShadow>
      <dodecahedronGeometry args={[1, 0]} />
      <meshStandardMaterial color={color} roughness={1} flatShading />
    </instancedMesh>
  );
}

/** The river: a winding band of water crossing in front of the castle. */
const RIVER: [number, number][] = [[-26, 5], [-16, 8.5], [-8, 11.5], [0, 12], [7, 10.5], [14, 12.5], [22, 17], [30, 19]];

/** The land: a sand diorama with a cliff edge, the river, and the rose rock under the castle. */
function Land({ p }: { p: Pal }) {
  const mound = useMemo(() => {
    const out: [number, number, number, number][] = [];
    for (let i = 0; i < 34; i++) {                         // rocks around the castle plateau
      const a = (i / 34) * Math.PI * 2, r = 6.75 + rand(i + 9) * 0.5, s = 0.32 + rand(i + 5) * 0.42;
      out.push([Math.cos(a) * r, 0.15 + s * 0.4, Math.sin(a) * r, s]);
    }
    for (const k of ["cultura", "creativita"] as TowerKey[]) { // the high mounds
      const [x, z] = PLACES[k];
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + rand(i) * 0.4, s = 0.4 + rand(i + 2) * 0.4;
        out.push([x + Math.cos(a) * 2.15, BASE[k] - 1.2 + rand(i + 3) * 0.5, z + Math.sin(a) * 2.15, s]);
      }
    }
    for (let i = 0; i < 18; i++) {                         // scattered boulders on the plain
      const a = rand(i * 4.1) * Math.PI * 2, r = 11 + rand(i * 2.9) * 10, s = 0.25 + rand(i * 1.3) * 0.45;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.abs(z - riverZ(x)) < 2.2) continue;
      out.push([x, s * 0.35, z, s]);
    }
    return out;
  }, []);
  return (
    <group>
      {/* the diorama slab: sand top, rose cliff */}
      <mesh position={[0, -1.1, 0]} receiveShadow>
        <cylinderGeometry args={[27, 26, 2.2, 10, 1]} />
        <meshStandardMaterial color={p.rockDeep} roughness={1} flatShading />
      </mesh>
      <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[27, 10]} />
        <meshStandardMaterial color={p.sand} roughness={1} />
      </mesh>
      <River p={p} />
      {/* castle plateau */}
      <mesh position={[0, 0.66, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[6.4, 7.0, 1.32, 9, 1]} />
        <meshStandardMaterial color={p.rock} roughness={1} flatShading />
      </mesh>
      <mesh position={[0, Y0 + 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[6.35, 9]} />
        <meshStandardMaterial color={p.grass} roughness={1} />
      </mesh>
      {/* high mounds under two towers */}
      {(["cultura", "creativita"] as TowerKey[]).map((k) => {
        const [x, z] = PLACES[k];
        return (
          <group key={k} position={[x, 0, z]}>
            <mesh position={[0, BASE[k] / 2, 0]} castShadow receiveShadow userData={{ tower: k }}>
              <cylinderGeometry args={[1.75, 2.35, BASE[k], 7, 1]} />
              <meshStandardMaterial color={p.rock} roughness={1} flatShading />
            </mesh>
            <mesh position={[0, BASE[k] + 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[1.74, 7]} />
              <meshStandardMaterial color={p.grass} roughness={1} />
            </mesh>
          </group>
        );
      })}
      <Rocks spots={mound} color={p.rock} />
    </group>
  );
}

function riverZ(x: number) {
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [x1, z1] = RIVER[i], [x2, z2] = RIVER[i + 1];
    if (x >= x1 && x <= x2) return z1 + ((x - x1) / (x2 - x1)) * (z2 - z1);
  }
  return 99;
}

function River({ p }: { p: Pal }) {
  return (
    <group>
      {RIVER.slice(0, -1).map(([x1, z1], i) => {
        const [x2, z2] = RIVER[i + 1];
        const len = Math.hypot(x2 - x1, z2 - z1) + 1.6, ang = Math.atan2(z2 - z1, x2 - x1);
        return (
          <group key={i} position={[(x1 + x2) / 2, 0, (z1 + z2) / 2]} rotation={[0, -ang, 0]}>
            <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <planeGeometry args={[len, 2.6]} />
              <meshStandardMaterial color={p.water} roughness={0.25} metalness={0.05} emissive={p.water} emissiveIntensity={p.dark ? 0.12 : 0.08} />
            </mesh>
            {[-1.45, 1.45].map((o) => (
              <mesh key={o} position={[0, 0.06, o]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[len, 0.3]} />
                <meshStandardMaterial color={p.sandDeep} roughness={1} />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
}

/** Round, faceted low-poly trees: cream crowns on rose trunks. Two instanced meshes. */
function Trees({ p, count }: { p: Pal; count: number }) {
  const crowns = useRef<THREE.InstancedMesh>(null);
  const trunks = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    let placed = 0;
    for (let i = 0; placed < count && i < count * 8; i++) {
      const inside = i % 7 === 0;                           // a few in the courtyard, most on the plain
      const a = rand(i * 1.7) * Math.PI * 2, r = inside ? 1.2 + rand(i) * 1.4 : 8.2 + rand(i * 2.3) * 15;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (inside && (Math.abs(x) < 1.9 && Math.abs(z) < 1.9)) continue;   // not inside the keep
      if (!inside && Math.abs(z - riverZ(x)) < 2.3) continue;              // not in the river
      if (!inside && x > -1.6 && x < 1.6 && z > 6) continue;               // keep the bridge road clear
      if (!inside && Math.hypot(x, z) > 25) continue;
      const s = (inside ? 0.6 : 0.75) + rand(i * 3.1) * 0.5, y = inside ? Y0 : 0;
      m.compose(new THREE.Vector3(x, y + 1.25 * s, z), q.setFromEuler(e.set(rand(i) * 0.6, rand(i + 1) * 3, 0)), new THREE.Vector3(s, s * 0.92, s));
      crowns.current!.setMatrixAt(placed, m);
      crowns.current!.setColorAt(placed, c.copy(p.crown).lerp(p.crownDeep, rand(i * 5.5) * 0.7));
      m.compose(new THREE.Vector3(x, y + 0.45 * s, z), q.setFromEuler(e.set((rand(i + 6) - 0.5) * 0.3, 0, (rand(i + 7) - 0.5) * 0.3)), new THREE.Vector3(s, s, s));
      trunks.current!.setMatrixAt(placed, m);
      placed++;
    }
    crowns.current!.count = trunks.current!.count = placed;
    crowns.current!.instanceMatrix.needsUpdate = trunks.current!.instanceMatrix.needsUpdate = true;
    if (crowns.current!.instanceColor) crowns.current!.instanceColor.needsUpdate = true;
  }, [count, p]);
  return (
    <group>
      <instancedMesh ref={crowns} args={[undefined, undefined, count]} castShadow receiveShadow>
        <icosahedronGeometry args={[0.72, 0]} />
        <meshStandardMaterial roughness={0.9} flatShading />
      </instancedMesh>
      <instancedMesh ref={trunks} args={[undefined, undefined, count]} castShadow>
        <cylinderGeometry args={[0.07, 0.11, 0.95, 5]} />
        <meshStandardMaterial color={p.trunk} roughness={1} flatShading />
      </instancedMesh>
    </group>
  );
}

const ring = (cx: number, cz: number, r: number, n = 10): [number, number, number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a1 = (i / n) * Math.PI * 2, a2 = ((i + 1) / n) * Math.PI * 2;
    return [cx + Math.cos(a1) * r, cz + Math.sin(a1) * r, cx + Math.cos(a2) * r, cz + Math.sin(a2) * r];
  });

/** Small crenellated round tower (the gate towers). */
function Turret({ p, x, z, h = 2.6 }: { p: Pal; x: number; z: number; h?: number }) {
  return (
    <group>
      <mesh position={[x, Y0 + h / 2, z]} castShadow receiveShadow>
        <cylinderGeometry args={[0.62, 0.7, h, 10]} />
        <meshStandardMaterial color={p.stone} roughness={0.95} flatShading />
      </mesh>
      <mesh position={[x, Y0 + h + 0.1, z]} castShadow>
        <cylinderGeometry args={[0.78, 0.66, 0.22, 10]} />
        <meshStandardMaterial color={p.stoneLight} roughness={0.95} flatShading />
      </mesh>
      <Merlons segments={ring(x, z, 0.7, 10)} y={Y0 + h + 0.35} color={p.stoneLight} />
      <mesh position={[x, Y0 + h * 0.62, z + 0.63]}><boxGeometry args={[0.18, 0.34, 0.05]} /><meshStandardMaterial color={p.window} emissive={p.window} emissiveIntensity={p.dark ? 1.2 : 0} /></mesh>
    </group>
  );
}

/** Curtain walls between the towers, the gate between two turrets, the road and the stone bridge. */
function Walls({ p }: { p: Pal }) {
  const H = 1.6, T = 0.55;
  const segs: [number, number, number, number][] = [[-R, -R, R, -R], [R, -R, R, R], [R, R, 0.9, R], [-0.9, R, -R, R], [-R, R, -R, -R]];
  const bz = riverZ(0);
  return (
    <group>
      {segs.map(([x1, z1, x2, z2], i) => {
        const horiz = z1 === z2;
        const len = horiz ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
        return (
          <mesh key={i} position={[(x1 + x2) / 2, Y0 + H / 2, (z1 + z2) / 2]} castShadow receiveShadow>
            <boxGeometry args={horiz ? [len, H, T] : [T, H, len]} />
            <meshStandardMaterial color={p.stone} roughness={0.95} flatShading />
          </mesh>
        );
      })}
      <Merlons segments={segs} y={Y0 + H + 0.16} color={p.stone} />
      {/* gate: arch between two turrets */}
      <mesh position={[0, Y0 + 1.75, R]} castShadow>
        <boxGeometry args={[1.8, 0.7, T]} />
        <meshStandardMaterial color={p.stone} roughness={0.95} flatShading />
      </mesh>
      <mesh position={[0, Y0 + 0.7, R + 0.05]}>
        <boxGeometry args={[1.0, 1.4, 0.06]} />
        <meshStandardMaterial color={p.wood} roughness={0.9} />
      </mesh>
      <Turret p={p} x={-1.25} z={R + 0.15} />
      <Turret p={p} x={1.25} z={R + 0.15} />
      {/* cobbled road down from the gate, then the arched stone bridge over the river */}
      <mesh position={[0, Y0 + 0.02, R + 1.6]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[1.5, 2.6]} />
        <meshStandardMaterial color={p.path} roughness={1} />
      </mesh>
      <mesh position={[0, 0.66, R + 3.3]} rotation={[-0.32, 0, 0]} receiveShadow castShadow>
        <boxGeometry args={[1.5, 0.12, 2.4]} />
        <meshStandardMaterial color={p.path} roughness={1} flatShading />
      </mesh>
      <mesh position={[0, 0.04, (R + 4.5 + bz - 1.6) / 2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[1.5, Math.max(0.1, bz - 1.6 - (R + 4.5))]} />
        <meshStandardMaterial color={p.path} roughness={1} />
      </mesh>
      <group position={[0, 0, bz]}>
        <mesh position={[0, 0.55, 0]} castShadow receiveShadow><boxGeometry args={[1.7, 0.28, 4.2]} /><meshStandardMaterial color={p.stone} roughness={0.95} flatShading /></mesh>
        {[-0.8, 0.8].map((x) => <mesh key={x} position={[x, 0.85, 0]} castShadow><boxGeometry args={[0.14, 0.34, 4.2]} /><meshStandardMaterial color={p.stoneLight} roughness={0.95} flatShading /></mesh>)}
        {[-1.6, 1.6].map((z) => <mesh key={z} position={[0, 0.25, z]} castShadow><boxGeometry args={[1.7, 0.5, 0.8]} /><meshStandardMaterial color={p.stone} roughness={0.95} flatShading /></mesh>)}
      </group>
      <mesh position={[0, 0.04, bz + 4.5]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[1.4, 5]} />
        <meshStandardMaterial color={p.path} roughness={1} />
      </mesh>
    </group>
  );
}

/** The hall in the middle, with its tiled gabled roof: the Great Archive. */
function Keep({ p, onOpen, hover, setHover, labels, total }: {
  p: Pal; onOpen: () => void; hover: boolean; setHover: (h: boolean) => void; labels: RefObject<HTMLDivElement>; total: number;
}) {
  const y0 = Y0;
  const handlers = {
    onPointerOver: (e: { stopPropagation: () => void }) => { e.stopPropagation(); setHover(true); },
    onPointerOut: () => setHover(false),
    onClick: (e: { stopPropagation: () => void }) => { e.stopPropagation(); onOpen(); },
  };
  return (
    <group userData={{ tower: "keep" }} position={[-0.3, 0, -0.4]}>
      <mesh position={[0, y0 + 1.25, 0]} castShadow receiveShadow userData={{ tower: "keep" }} {...handlers}>
        <boxGeometry args={[3.6, 2.5, 2.4]} />
        <meshStandardMaterial color={p.stoneLight} roughness={0.9} flatShading emissive={p.gold} emissiveIntensity={hover ? 0.14 : 0} />
      </mesh>
      {/* gabled roof: a triangular prism along x */}
      <mesh position={[0, y0 + 2.5 + 0.72, 0]} rotation={[0, 0, Math.PI / 2]} castShadow userData={{ tower: "keep" }} {...handlers}>
        <cylinderGeometry args={[1.62, 1.62, 3.9, 3, 1]} />
        <meshStandardMaterial color={p.roof} roughness={0.85} flatShading emissive={p.gold} emissiveIntensity={hover ? 0.1 : 0} />
      </mesh>
      {/* gable ends and chimney */}
      <mesh position={[1.1, y0 + 3.75, -0.5]} castShadow><boxGeometry args={[0.36, 0.9, 0.36]} /><meshStandardMaterial color={p.stone} roughness={0.95} flatShading /></mesh>
      {/* corner round tower of the hall */}
      <mesh position={[-1.85, y0 + 2.1, -1.05]} castShadow userData={{ tower: "keep" }} {...handlers}>
        <cylinderGeometry args={[0.72, 0.78, 4.2, 10]} />
        <meshStandardMaterial color={p.stone} roughness={0.9} flatShading />
      </mesh>
      <mesh position={[-1.85, y0 + 4.3, -1.05]} castShadow>
        <cylinderGeometry args={[0.86, 0.74, 0.24, 10]} />
        <meshStandardMaterial color={p.stoneLight} roughness={0.95} flatShading />
      </mesh>
      <Merlons segments={ring(-1.85, -1.05, 0.78, 10)} y={y0 + 4.56} color={p.stoneLight} />
      <mesh position={[-1.85, y0 + 5.2, -1.05]}><cylinderGeometry args={[0.02, 0.02, 1.1, 4]} /><meshStandardMaterial color={p.wood} /></mesh>
      <mesh position={[-1.62, y0 + 5.55, -1.05]}><planeGeometry args={[0.45, 0.28]} /><meshStandardMaterial color={p.gold} side={THREE.DoubleSide} /></mesh>
      {/* door and arched windows */}
      <mesh position={[0, y0 + 0.62, 1.21]}><boxGeometry args={[0.8, 1.24, 0.04]} /><meshStandardMaterial color={p.wood} roughness={0.9} /></mesh>
      {[-1.15, 1.15].map((x) => (
        <mesh key={x} position={[x, y0 + 1.55, 1.21]}>
          <boxGeometry args={[0.36, 0.62, 0.04]} />
          <meshStandardMaterial color={p.window} emissive={p.window} emissiveIntensity={p.dark ? 1.4 : 0} />
        </mesh>
      ))}
      <Html portal={labels} position={[0, y0 + 4.9, 0]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
        <div className={`whitespace-nowrap rounded-[6px] border border-line bg-surface/92 px-3 py-1.5 text-center shadow-sm backdrop-blur transition-opacity duration-300 ${hover ? "opacity-100" : "opacity-0"}`}>
          <div className="font-display text-[20px] leading-none text-fg">Il Grande Archivio</div>
          <div className="mt-1 text-[11.5px] text-muted">{total} {total === 1 ? "documento" : "documenti"} in tutte le torri</div>
        </div>
      </Html>
    </group>
  );
}

/** One of the four towers. The band height and the lit windows follow the real document count. */
function Tower({ t, p, data, max, hover, setHover, onOpen, labels, highlight }: {
  t: (typeof TOWERS)[number]; p: Pal; data: CastleTower | undefined; max: number; hover: boolean;
  setHover: (k: TowerKey | null) => void; onOpen: (k: TowerKey) => void; labels: RefObject<HTMLDivElement>; highlight: boolean;
}) {
  const [x, z] = PLACES[t.key];
  const h = HEIGHT[t.key] - (BASE[t.key] - Y0) * 0.75, y0 = BASE[t.key], r = 1.05;
  const count = data?.count ?? 0;
  const fill = max ? count / max : 0;
  const wall = useMemo(() => p.stone.clone().lerp(new THREE.Color(t.paint[2]), 0.14), [t, p]);
  const trim = useMemo(() => p.stoneLight.clone(), [p]);
  const banner = useMemo(() => new THREE.Color(t.paint[2]), [t]);
  const group = useRef<THREE.Group>(null);
  const windows = useRef<THREE.InstancedMesh>(null);
  const lit = Math.min(8, Math.ceil(fill * 8));

  useEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    for (let i = 0; i < 8; i++) {
      const a = (i % 4) * (Math.PI / 2) + Math.PI / 4 + (i >= 4 ? Math.PI / 4 : 0);
      const wy = y0 + 1.3 + (i >= 4 ? 1.7 : 0.4) * (h / 5);
      m.compose(new THREE.Vector3(Math.sin(a) * (r - 0.02), wy, Math.cos(a) * (r - 0.02)),
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a), new THREE.Vector3(1, 1, 1));
      windows.current!.setMatrixAt(i, m);
      windows.current!.setColorAt(i, i < lit ? c.copy(p.dark ? p.gold : banner) : c.copy(p.dark ? new THREE.Color("#2a2a2a") : new THREE.Color("#6d655b")));
    }
    windows.current!.instanceMatrix.needsUpdate = true;
    if (windows.current!.instanceColor) windows.current!.instanceColor.needsUpdate = true;
  }, [lit, h, p, banner]);

  useFrame((_, dt) => {
    if (!group.current) return;
    const target = hover || highlight ? 1.045 : 1;
    const s = group.current.scale.x + (target - group.current.scale.x) * Math.min(1, dt * 10);
    group.current.scale.setScalar(s);
  });

  const handlers = {
    onPointerOver: (e: { stopPropagation: () => void }) => { e.stopPropagation(); setHover(t.key); },
    onPointerOut: () => setHover(null),
    onClick: (e: { stopPropagation: () => void }) => { e.stopPropagation(); onOpen(t.key); },
  };
  const glow = hover || highlight ? 0.35 : 0;

  return (
    <group ref={group} position={[x, 0, z]} userData={{ tower: t.key }}>
      <mesh position={[0, y0 + h / 2, 0]} castShadow receiveShadow userData={{ tower: t.key }} {...handlers}>
        <cylinderGeometry args={[r, r * 1.08, h, 10]} />
        <meshStandardMaterial color={wall} roughness={0.9} flatShading emissive={banner} emissiveIntensity={glow * 0.35} />
      </mesh>
      {/* the knowledge band: its height grows with the tower's documents */}
      <mesh position={[0, y0 + 0.2 + (h - 0.6) * Math.max(0.04, fill) / 2, 0]} userData={{ tower: t.key }} {...handlers}>
        <cylinderGeometry args={[r * 1.012, r * 1.012, (h - 0.6) * Math.max(0.04, fill), 10, 1, true]} />
        <meshStandardMaterial color={banner} roughness={0.8} flatShading transparent opacity={p.dark ? 0.55 : 0.35}
          emissive={banner} emissiveIntensity={glow + (p.dark ? 0.25 : 0)} />
      </mesh>
      <instancedMesh ref={windows} args={[undefined, undefined, 8]}>
        <boxGeometry args={[0.2, 0.38, 0.06]} />
        <meshStandardMaterial roughness={0.6} emissive={p.dark ? p.gold : new THREE.Color("#000")} emissiveIntensity={p.dark ? 0.9 : 0} />
      </instancedMesh>
      {/* corbelled gallery and roof */}
      <mesh position={[0, y0 + h + 0.14, 0]} castShadow userData={{ tower: t.key }} {...handlers}>
        <cylinderGeometry args={[r * 1.22, r * 1.05, 0.3, 10]} />
        <meshStandardMaterial color={trim} roughness={0.9} flatShading />
      </mesh>
      <mesh position={[0, y0 + h + 1.42, 0]} castShadow userData={{ tower: t.key }} {...handlers}>
        <coneGeometry args={[r * 1.5, 2.4, 12]} />
        <meshStandardMaterial color={p.terracotta} roughness={0.85} flatShading emissive={banner} emissiveIntensity={glow * 0.25} />
      </mesh>
      <mesh position={[0, y0 + h + 2.9, 0]}><cylinderGeometry args={[0.025, 0.025, 0.9, 4]} /><meshStandardMaterial color={p.wood} /></mesh>
      <mesh position={[0.27, y0 + h + 3.15, 0]}><planeGeometry args={[0.5, 0.3]} /><meshStandardMaterial color={banner} side={THREE.DoubleSide} emissive={banner} emissiveIntensity={glow} /></mesh>
      {p.dark && <pointLight position={[0, y0 + h * 0.6, r + 0.8]} color={p.gold} intensity={count ? 4 : 1} distance={5} decay={1.8} />}
      <Html portal={labels} position={[0, y0 + h + 3.7, 0]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
        <div className={`whitespace-nowrap rounded-[6px] border border-line bg-surface/92 px-3 py-1.5 text-center shadow-sm backdrop-blur transition-[opacity,transform] duration-300 ${hover || highlight ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"}`}>
          <div className="font-display text-[20px] leading-none" style={{ color: t.hue }}>{t.name}</div>
          <div className="mt-1 text-[11.5px] text-muted">
            {highlight ? "Rilascia qui: questa torre sarà la categoria proposta"
              : count === 0 ? "ancora vuota, clicca per entrare" : `${count} ${count === 1 ? "documento" : "documenti"}, clicca per entrare`}
          </div>
        </div>
      </Html>
    </group>
  );
}

/** Camera: orbit limited to a pleasant range; fly-in toward a tower before opening it. */
function Rig({ fly, reduce, controls }: { fly: { to: THREE.Vector3; look: THREE.Vector3; done: () => void } | null; reduce: boolean; controls: RefObject<OrbitControlsImpl | null> }) {
  const { camera } = useThree();
  const t0 = useRef<number | null>(null);
  const from = useRef({ pos: new THREE.Vector3(), look: new THREE.Vector3() });
  useEffect(() => {
    if (!fly) return;
    t0.current = null;
    from.current.pos.copy(camera.position);
    from.current.look.copy(controls.current?.target ?? new THREE.Vector3());
    if (reduce) { fly.done(); }
  }, [fly, camera, controls, reduce]);
  useFrame(({ clock }) => {
    if (!fly || reduce) return;
    if (t0.current === null) t0.current = clock.elapsedTime;
    const k = Math.min(1, (clock.elapsedTime - t0.current) / 0.95);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    camera.position.lerpVectors(from.current.pos, fly.to, e);
    const look = from.current.look.clone().lerp(fly.look, e);
    camera.lookAt(look);
    if (controls.current) controls.current.target.copy(look);
    if (k >= 1) { t0.current = null; fly.done(); }
  });
  return null;
}

/** Exposes picking (for drag-and-drop over the canvas) and camera reset to the page. */
const Picker = forwardRef<CastleHandle, { controls: RefObject<OrbitControlsImpl | null> }>(({ controls }, ref) => {
  const { camera, scene, gl } = useThree();
  const ray = useMemo(() => new THREE.Raycaster(), []);
  useImperativeHandle(ref, () => ({
    pick(clientX, clientY) {
      const rect = gl.domElement.getBoundingClientRect();
      const v = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(v, camera);
      for (const hit of ray.intersectObjects(scene.children, true)) {
        let o: THREE.Object3D | null = hit.object;
        while (o) { if (o.userData?.tower) return o.userData.tower; o = o.parent; }
      }
      return null;
    },
    reset() { controls.current?.reset(); },
  }), [camera, scene, gl, ray, controls]);
  return null;
});

const Castle3D = forwardRef<CastleHandle, {
  data: CastleData; onOpen: (k: TowerKey | "keep") => void; dropTarget: TowerKey | "keep" | null;
}>(function Castle3D({ data, onOpen, dropTarget }, ref) {
  const [wrap, active] = useActive<HTMLDivElement>();
  const labels = useRef<HTMLDivElement>(null!);
  const controls = useRef<OrbitControlsImpl | null>(null);
  const p = usePalette();
  const weak = useMemo(() => lowPower(), []);
  const [quality, setQuality] = useState<"high" | "low">(weak ? "low" : "high");
  const reduce = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const [hover, setHoverState] = useState<TowerKey | "keep" | null>(null);
  const [fly, setFly] = useState<{ to: THREE.Vector3; look: THREE.Vector3; done: () => void } | null>(null);
  const [idle, setIdle] = useState(true);
  const max = Math.max(1, ...data.towers.map((t) => t.count));
  const byKey = useMemo(() => new Map(data.towers.map((t) => [t.key, t])), [data]);

  const setHover = useCallback((k: TowerKey | "keep" | null) => {
    setHoverState(k);
    document.body.style.cursor = k ? "pointer" : "";
  }, []);
  useEffect(() => () => { document.body.style.cursor = ""; }, []);

  const open = useCallback((k: TowerKey | "keep") => {
    if (fly) return;
    const [x, z] = k === "keep" ? [0, 0] : PLACES[k];
    const out = new THREE.Vector3(x, 0, z).normalize();
    if (k === "keep") out.set(0, 0, 1);
    const look = new THREE.Vector3(x, k === "keep" ? 3.0 : BASE[k] + HEIGHT[k] * 0.55, z);
    const to = look.clone().add(out.multiplyScalar(k === "keep" ? 7.5 : 5.2)).add(new THREE.Vector3(0, 1.4, 0));
    setFly({ to, look, done: () => { setFly(null); onOpen(k); } });
  }, [fly, onOpen]);

  return (
    <div ref={wrap} className="relative h-full w-full" onPointerDown={() => setIdle(false)}>
      <Canvas frameloop={active ? "always" : "never"} dpr={[1, quality === "high" ? 1.75 : 1]} shadows={quality === "high"}
        camera={{ position: [24, 24, 30], fov: 30, near: 0.5, far: 180 }}
        gl={{ antialias: quality === "high", alpha: true, powerPreference: weak ? "low-power" : "default" }}
        onCreated={({ gl }) => { gl.shadowMap.type = THREE.PCFSoftShadowMap; }}>
        <PerformanceMonitor onDecline={() => setQuality("low")} />
        <AdaptiveDpr pixelated={false} />
        <fog attach="fog" args={[p.sky, p.dark ? 44 : 50, p.dark ? 95 : 110]} />
        <hemisphereLight args={[p.dark ? "#8ea3c2" : "#fff3e2", p.dark ? "#1a1d22" : "#e8c3c4", p.dark ? 0.5 : 1.15]} />
        <ambientLight intensity={p.dark ? 0.14 : 0.3} />
        <directionalLight position={p.dark ? [-14, 22, -8] : [-10, 24, 14]} intensity={p.dark ? 0.6 : 2.1}
          color={p.dark ? "#a9bbdd" : "#fff0da"} castShadow={quality === "high"}
          shadow-mapSize={[1536, 1536]} shadow-camera-left={-24} shadow-camera-right={24} shadow-camera-top={24}
          shadow-camera-bottom={-24} shadow-bias={-0.0004} />
        <Land p={p} />
        <Trees p={p} count={quality === "high" ? 90 : 45} />
        <Walls p={p} />
        <Keep p={p} onOpen={() => open("keep")} hover={hover === "keep"} setHover={(h) => setHover(h ? "keep" : null)} labels={labels} total={data.total} />
        {TOWERS.map((t) => (
          <Tower key={t.key} t={t} p={p} data={byKey.get(t.key)} max={max} hover={hover === t.key} highlight={dropTarget === t.key}
            setHover={setHover} onOpen={open} labels={labels} />
        ))}
        <OrbitControls ref={controls} enabled={!fly} enablePan={false} enableDamping dampingFactor={0.08}
          minDistance={18} maxDistance={62} minPolarAngle={0.6} maxPolarAngle={1.12}
          target={[-4.5, 1.2, 3]} autoRotate={idle && !reduce && !fly && !hover} autoRotateSpeed={0.35}
          onStart={() => setIdle(false)} />
        <Rig fly={fly} reduce={reduce} controls={controls} />
        <Picker ref={ref} controls={controls} />
      </Canvas>
      <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden" />
    </div>
  );
});

export default Castle3D;
