// THE CASTLE: the home of SELF CASTLE, an original low-poly castle in a terraced diorama
// (warm sand, rose rock, a river and a stone bridge, cream trees), after the reference image.
// Four towers stand at the corners of the curtain wall, one per tower of the archive, each with
// its own architecture (round library tower, square crenellated work tower, octagonal tower of the
// arts with pennants, slender private tower with a gold spire); the keep in the middle is the Great
// Archive. Buildings made in the Architect's Workshop (castle.json) stand on the plain around the
// castle, in quarters, joined to it by paths and footbridges. The height of a tower's lit band, the
// number of lit windows and the labels come from real counts: nothing in the scene is decorative data.
// Interaction: limited orbit and zoom, hover to read a building, click to fly to its door, pass
// through it and enter (the page then opens the first room).
// Performance: flat-shaded low-poly geometry, instanced merlons/trees/rocks/windows, render loop
// only while visible, adaptive resolution, shadows only on capable hardware. No WebGL → SVG fallback.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { AdaptiveDpr, Html, OrbitControls, PerformanceMonitor } from "@react-three/drei";
import { Inhabitants, pingInteractive } from "./Inhabitants";
import { AMBIENT, Atmosphere, animateWater, animateWind, lightsFor } from "./Atmosphere";
import { useEnvironment, type Env, type Season } from "../lib/environment";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import type { TowerKey } from "../lib/api";
import type { StructureSummary } from "../lib/castle";
import { cssColor } from "../lib/rooms";
import { lowPower, useActive, useThemeVersion } from "../lib/webgl";

/** A building as the scene needs it: the castle summary from /api/castle (active buildings). */
export type CastleBuilding = Pick<StructureSummary, "slug" | "name" | "count" | "last" | "building_type" | "type_label"
  | "architecture_style" | "size" | "primary_color" | "secondary_color" | "accent_color" | "position" | "is_system" | "private">;
export interface CastleData { buildings: CastleBuilding[]; total: number }
export interface CastleHandle { pick: (clientX: number, clientY: number) => TowerKey | "keep" | null; reset: () => void }

const R = 3.7;                                    // half side of the curtain wall
const PLACES: Record<string, [number, number]> = {
  cultura: [-R, -R], lavoro: [R, -R], creativita: [R, R], personale: [-R, R],
};
const HEIGHT: Record<string, number> = { cultura: 5.4, lavoro: 4.8, creativita: 5.0, personale: 4.4 };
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
// Seasonal colours of vegetation and ground (summer is the reference diorama).
const SEASON: Record<Season, Partial<Record<keyof typeof DAY, string>>> = {
  spring: { crown: "#f2c3cf", crownDeep: "#a9c47e", grass: "#dcdc98" },
  summer: {},
  autumn: { crown: "#eea052", crownDeep: "#c8562e", grass: "#dcc17f" },
  winter: { crown: "#eef0f3", crownDeep: "#c3ccc9", grass: "#ebe9e4" },
};
function usePalette(env: Env) {
  const v = useThemeVersion();
  return useMemo(() => {
    const themeDark = document.documentElement.classList.contains("dark");
    const dark = themeDark || env.phase === "night";
    const DAYS = { ...DAY, ...SEASON[env.season], ...(env.weather === "snow" ? { sand: "#efeef0", sandDeep: "#dddce2", grass: "#f4f4f6", crown: "#f2f4f6" } : {}) };
    const night = new THREE.Color("#2c3552");
    const c = (hex: string) => dark ? new THREE.Color(hex).multiplyScalar(0.5).lerp(night, 0.28) : new THREE.Color(hex);
    const out = Object.fromEntries(Object.entries(DAYS).map(([k, h]) => [k, c(h)])) as Record<keyof typeof DAY, THREE.Color>;
    return {
      dark, themeDark, ...out, tint: c,
      // kept names used by the rest of the scene
      ivory: out.stoneLight, terracotta: out.roof, sky: pal("var(--bg)"),
      window: new THREE.Color(dark ? "#ffcf7a" : "#5b4f63"),
    };
  }, [v, env.phase, env.season, env.weather]); // eslint-disable-line react-hooks/exhaustive-deps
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
const BASE: Record<string, number> = { cultura: 2.7, lavoro: 1.32, creativita: 2.45, personale: 1.32 };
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

/** Where the river meets the rim of the diorama (radius 27) going east: there it falls. */
const FALL = (() => {
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [x1, z1] = RIVER[i], [x2, z2] = RIVER[i + 1];
    if (Math.hypot(x1, z1) < 27 && Math.hypot(x2, z2) >= 27) {
      let lo = 0, hi = 1;
      for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (Math.hypot(x1 + (x2 - x1) * m, z1 + (z2 - z1) * m) < 27) lo = m; else hi = m; }
      return { x: x1 + (x2 - x1) * lo, z: z1 + (z2 - z1) * lo };
    }
  }
  return null;
})();

function River({ p }: { p: Pal }) {
  const water = useMemo(() => animateWater(new THREE.MeshStandardMaterial({ color: p.water, roughness: 0.25, metalness: 0.05,
    emissive: p.water, emissiveIntensity: p.dark ? 0.12 : 0.08 })), [p]);
  const fall = useMemo(() => animateWater(new THREE.MeshStandardMaterial({ color: p.water.clone().lerp(new THREE.Color("#ffffff"), 0.25),
    roughness: 0.3, emissive: p.water, emissiveIntensity: p.dark ? 0.15 : 0.1, side: THREE.DoubleSide }), 1.4), [p]);
  return (
    <group>
      {FALL && (
        <group position={[FALL.x, -1.08, FALL.z]} rotation={[0, -Math.atan2(FALL.z, FALL.x) + Math.PI / 2, 0]}>
          <mesh material={fall} position={[0, 0, 0.12]}><planeGeometry args={[2.6, 2.25, 1, 6]} /></mesh>
          <mesh position={[0, -1.12, 0.6]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[1.3, 8]} /><meshBasicMaterial color="#ffffff" transparent opacity={0.35} /></mesh>
        </group>
      )}
      {RIVER.slice(0, -1).map(([x1, z1], i) => {
        const [x2, z2] = RIVER[i + 1];
        const len = Math.hypot(x2 - x1, z2 - z1) + 1.6, ang = Math.atan2(z2 - z1, x2 - x1);
        return (
          <group key={i} position={[(x1 + x2) / 2, 0, (z1 + z2) / 2]} rotation={[0, -ang, 0]}>
            <mesh material={water} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <planeGeometry args={[len, 2.6]} />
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
function Trees({ p, count, avoid }: { p: Pal; count: number; avoid: [number, number, number][] }) {
  const crowns = useRef<THREE.InstancedMesh>(null);
  const crownMat = useMemo(() => animateWind(new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), 0.06), []);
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
      if (!inside && x > -4.4 && x < 4.4 && z > 7.6 && z < 10.8) continue;  // the square where the residents work
      if (!inside && Math.hypot(x, z) > 25) continue;
      if (!inside && avoid.some(([ax, az, ar]) => Math.hypot(x - ax, z - az) < ar + 0.9)) continue; // not on a building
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
  }, [count, p, avoid]);
  return (
    <group>
      <instancedMesh ref={crowns} args={[undefined, crownMat, count]} castShadow receiveShadow>
        <icosahedronGeometry args={[0.72, 0]} />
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

// -- buildings ---------------------------------------------------------------------------------

const SIZE: Record<string, number> = { small: 0.8, medium: 1, large: 1.25 };
type Hover = (k: string | null) => void;
type Pointer = { stopPropagation: () => void };

/** Colours of one building: its own three colours, softened toward the diorama stone. */
function useLook(b: CastleBuilding, p: Pal) {
  return useMemo(() => {
    const prim = p.tint(b.primary_color), sec = p.tint(b.secondary_color), acc = p.tint(b.accent_color);
    return {
      wall: p.stone.clone().lerp(prim, 0.62), trim: p.stoneLight.clone().lerp(prim, 0.35),
      roof: sec, accent: acc, gold: p.gold, wood: p.wood,
    };
  }, [b.primary_color, b.secondary_color, b.accent_color, p]);
}
type Look = ReturnType<typeof useLook>;

/** Where a building stands and which way its door looks (toward the middle of the castle). */
function siteOf(b: CastleBuilding) {
  const [x, z] = b.is_system && PLACES[b.slug] ? PLACES[b.slug] : [b.position.x, b.position.z];
  const y0 = b.is_system ? (BASE[b.slug] ?? Y0) : 0;
  const yaw = Math.atan2(-x, -z);                          // local +z points to the castle centre
  return { x, z, y0, yaw, dir: new THREE.Vector3(-x, 0, -z).normalize() };
}
const bodyRadius = (b: CastleBuilding) => {
  const s = SIZE[b.size] ?? 1;
  if (b.is_system) return b.architecture_style === "slender" ? 0.8 : 1.05;
  return ({ tower: 0.85, house: 1.0, pavilion: 1.35, library: 1.25, lab: 1.05, custom: 1.0 } as Record<string, number>)[b.building_type] * s;
};

/** Gently grows the hovered building. */
function Lift({ on, children }: { on: boolean; children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (!g.current) return;
    const target = on ? 1.045 : 1;
    g.current.scale.setScalar(g.current.scale.x + (target - g.current.scale.x) * Math.min(1, dt * 10));
  });
  return <group ref={g}>{children}</group>;
}

/** Flat-shaded standard material, the house style of the whole diorama. */
const Mat = ({ c, glow = 0, e, rough = 0.9, ...rest }: { c: THREE.Color; glow?: number; e?: THREE.Color; rough?: number } & Record<string, unknown>) =>
  <meshStandardMaterial color={c} roughness={rough} flatShading emissive={e ?? c} emissiveIntensity={glow} {...rest} />;

/** Instanced windows around a round/polygonal body; `lit` of them glow (real document count). */
function Windows({ r, rows, y0, h, lit, n, p, color, sides }: {
  r: number; rows: number; y0: number; h: number; lit: number; n: number; p: Pal; color: THREE.Color; sides?: number;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const total = n * rows;
  useEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    const off = sides ? Math.PI / sides : Math.PI / 4;
    for (let i = 0; i < total; i++) {
      const row = Math.floor(i / n), a = (i % n) * ((Math.PI * 2) / n) + off + (row % 2 ? Math.PI / n : 0);
      const wy = y0 + h * (0.3 + (row + 0.5) * (0.55 / rows));
      const rr = sides ? r * Math.cos(Math.PI / sides) : r;
      m.compose(new THREE.Vector3(Math.sin(a) * (rr - 0.01), wy, Math.cos(a) * (rr - 0.01)),
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a), new THREE.Vector3(1, 1, 1));
      ref.current!.setMatrixAt(i, m);
      ref.current!.setColorAt(i, i < lit ? c.copy(p.dark ? p.gold : color) : c.copy(p.dark ? new THREE.Color("#2a2a2a") : new THREE.Color("#6d655b")));
    }
    ref.current!.instanceMatrix.needsUpdate = true;
    if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true;
  }, [r, rows, y0, h, lit, n, p, color, sides, total]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, total]}>
      <boxGeometry args={[0.18, 0.34, 0.06]} />
      <meshStandardMaterial roughness={0.6} emissive={p.dark ? p.gold : new THREE.Color("#000")} emissiveIntensity={p.dark ? 0.9 : 0} />
    </instancedMesh>
  );
}

/** Turns its children around the pole with the wind. */
function Wave({ children, seed }: { children: React.ReactNode; seed: number }) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!g.current) return;
    const t = AMBIENT.time.value, w = AMBIENT.wind.value;
    g.current.rotation.y = Math.sin(t * (2 + w) + seed) * 0.18 * w + Math.sin(t * 5.3 + seed * 2) * 0.05 * w;
  });
  return <group ref={g}>{children}</group>;
}
/** A flag on a pole. */
const Flag = ({ x, y, z, c, glow, w = 0.5 }: { x: number; y: number; z: number; c: THREE.Color; glow: number; w?: number }) => (
  <group position={[x, y, z]}>
    <mesh position={[0, 0.45, 0]}><cylinderGeometry args={[0.022, 0.022, 0.9, 4]} /><meshStandardMaterial color="#8a6a55" /></mesh>
    <Wave seed={x * 3 + z}>
      <mesh position={[w / 2 + 0.02, 0.72, 0]}><planeGeometry args={[w, w * 0.6]} /><meshStandardMaterial color={c} side={THREE.DoubleSide} emissive={c} emissiveIntensity={glow} /></mesh>
    </Wave>
  </group>
);
/** A triangular pennant. */
const Pennant = ({ x, y, z, c, a }: { x: number; y: number; z: number; c: THREE.Color; a: number }) => (
  <group position={[x, y, z]} rotation={[0, a, 0]}>
    <mesh position={[0, 0.35, 0]}><cylinderGeometry args={[0.018, 0.018, 0.7, 4]} /><meshStandardMaterial color="#8a6a55" /></mesh>
    <Wave seed={a * 5}>
      <mesh position={[0.17, 0.58, 0]} rotation={[0, 0, -Math.PI / 2]}><coneGeometry args={[0.1, 0.34, 3]} /><meshStandardMaterial color={c} flatShading side={THREE.DoubleSide} /></mesh>
    </Wave>
  </group>
);

/**
 * A tower body in one of four architectures. Local frame: base at y0, door on +z.
 *  round: library tower, conical roof, side turret, blue band.   square: crenellated, hipped roof, balcony.
 *  octagonal: eight faces, pennants of many colours.              slender: narrow, tall gold spire.
 */
function TowerBody({ b, p, L, y0, h, r, fill, glow, handlers }: {
  b: CastleBuilding; p: Pal; L: Look; y0: number; h: number; r: number; fill: number; glow: number; handlers: object;
}) {
  const style = b.architecture_style;
  const sides = style === "octagonal" ? 8 : style === "square" ? 4 : 12;
  const lit = Math.min(12, Math.ceil(fill * 12));
  const band = (h - 0.6) * Math.max(0.04, fill);
  const ud = { tower: b.slug };
  if (style === "square") {
    const w = r * 1.8;
    const top: [number, number, number, number][] = [[-w / 2, -w / 2, w / 2, -w / 2], [w / 2, -w / 2, w / 2, w / 2], [w / 2, w / 2, -w / 2, w / 2], [-w / 2, w / 2, -w / 2, -w / 2]];
    return (
      <group>
        <mesh position={[0, y0 + h / 2, 0]} castShadow receiveShadow userData={ud} {...handlers}>
          <boxGeometry args={[w, h, w]} /><Mat c={L.wall} glow={glow * 0.3} e={L.accent} />
        </mesh>
        {/* stone quoins on the corners */}
        {[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => (
          <mesh key={`${sx}${sz}`} position={[sx * w / 2, y0 + h / 2, sz * w / 2]} castShadow><boxGeometry args={[0.22, h, 0.22]} /><Mat c={L.trim} /></mesh>
        ))}
        <mesh position={[0, y0 + 0.2 + band / 2, w / 2 + 0.012]} userData={ud} {...handlers}>
          <planeGeometry args={[w * 0.8, band]} />
          <meshStandardMaterial color={L.accent} transparent opacity={p.dark ? 0.55 : 0.4} emissive={L.accent} emissiveIntensity={glow + (p.dark ? 0.25 : 0)} />
        </mesh>
        <mesh position={[0, y0 + h + 0.12, 0]} castShadow userData={ud} {...handlers}><boxGeometry args={[w + 0.3, 0.24, w + 0.3]} /><Mat c={L.trim} /></mesh>
        <Merlons segments={top.map(([a, b2, c, d]) => [a * 1.08, b2 * 1.08, c * 1.08, d * 1.08])} y={y0 + h + 0.4} color={L.trim} />
        <mesh position={[0, y0 + h + 1.0, 0]} rotation={[0, Math.PI / 4, 0]} castShadow userData={ud} {...handlers}>
          <coneGeometry args={[w * 0.62, 1.5, 4]} /><Mat c={L.roof} glow={glow * 0.25} e={L.accent} rough={0.85} />
        </mesh>
        {/* wooden balcony of the work tower */}
        <mesh position={[0, y0 + h * 0.62, w / 2 + 0.22]} castShadow><boxGeometry args={[w * 0.55, 0.1, 0.45]} /><Mat c={L.wood} /></mesh>
        <mesh position={[0, y0 + h * 0.62 + 0.22, w / 2 + 0.44]}><boxGeometry args={[w * 0.55, 0.34, 0.04]} /><Mat c={L.wood} /></mesh>
        {[-1, 1].map((sx) => [0.25, 0.55, 0.78].map((k, j) => (
          <mesh key={`${sx}${j}`} position={[sx * (w / 2 + 0.01), y0 + h * k, 0]} rotation={[0, sx * Math.PI / 2, 0]}>
            <boxGeometry args={[0.2, 0.36, 0.05]} />
            <meshStandardMaterial color={j < lit / 2 ? (p.dark ? p.gold : L.accent) : new THREE.Color("#6d655b")} emissive={p.gold} emissiveIntensity={p.dark && j < lit / 2 ? 0.9 : 0} />
          </mesh>
        )))}
        <Flag x={0} y={y0 + h + 1.65} z={0} c={L.accent} glow={glow} />
      </group>
    );
  }
  const rr = style === "slender" ? r * 0.78 : r;
  return (
    <group>
      <mesh position={[0, y0 + h / 2, 0]} castShadow receiveShadow userData={ud} {...handlers}>
        <cylinderGeometry args={[rr, rr * 1.08, h, sides]} /><Mat c={L.wall} glow={glow * 0.3} e={L.accent} />
      </mesh>
      {/* the knowledge band: its height grows with the building's documents */}
      <mesh position={[0, y0 + 0.2 + band / 2, 0]} userData={ud} {...handlers}>
        <cylinderGeometry args={[rr * 1.015, rr * 1.015, band, sides, 1, true]} />
        <meshStandardMaterial color={L.accent} roughness={0.8} flatShading transparent opacity={p.dark ? 0.55 : 0.35}
          emissive={L.accent} emissiveIntensity={glow + (p.dark ? 0.25 : 0)} />
      </mesh>
      <Windows r={rr} rows={style === "slender" ? 3 : 2} y0={y0} h={h} lit={lit} n={style === "octagonal" ? 8 : style === "slender" ? 3 : 5} p={p} color={L.accent} sides={style === "octagonal" ? 8 : undefined} />
      {style === "round" && (
        <>
          {/* a blue string course and a reading turret on the side */}
          <mesh position={[0, y0 + h * 0.72, 0]}><cylinderGeometry args={[rr * 1.06, rr * 1.06, 0.14, sides]} /><Mat c={L.accent} /></mesh>
          <group position={[rr * 0.92, 0, -rr * 0.35]}>
            <mesh position={[0, y0 + h * 0.36, 0]} castShadow userData={ud} {...handlers}><cylinderGeometry args={[rr * 0.42, rr * 0.46, h * 0.72, 10]} /><Mat c={L.trim} /></mesh>
            <mesh position={[0, y0 + h * 0.72 + 0.55, 0]} castShadow userData={ud} {...handlers}><coneGeometry args={[rr * 0.56, 1.1, 10]} /><Mat c={L.accent} rough={0.85} /></mesh>
          </group>
        </>
      )}
      <mesh position={[0, y0 + h + 0.14, 0]} castShadow userData={ud} {...handlers}>
        <cylinderGeometry args={[rr * 1.22, rr * 1.05, 0.3, sides]} /><Mat c={L.trim} />
      </mesh>
      {style === "slender" ? (
        <>
          <mesh position={[0, y0 + h * 0.66, 0]}><cylinderGeometry args={[rr * 1.3, rr * 1.3, 0.08, 12]} /><Mat c={L.gold} /></mesh>
          <mesh position={[0, y0 + h + 1.9, 0]} castShadow userData={ud} {...handlers}>
            <coneGeometry args={[rr * 1.15, 3.4, 12]} /><Mat c={L.roof} glow={glow * 0.25} e={L.accent} rough={0.85} />
          </mesh>
          <mesh position={[0, y0 + h + 3.85, 0]}><coneGeometry args={[0.09, 0.7, 6]} /><Mat c={L.gold} glow={p.dark ? 0.6 : 0.15} e={L.gold} rough={0.4} metalness={0.4} /></mesh>
          <mesh position={[0, y0 + h + 3.45, 0]}><sphereGeometry args={[0.11, 8, 6]} /><Mat c={L.gold} rough={0.4} metalness={0.4} /></mesh>
        </>
      ) : (
        <>
          <mesh position={[0, y0 + h + (style === "octagonal" ? 1.15 : 1.42), 0]} castShadow userData={ud} {...handlers}>
            <coneGeometry args={[rr * 1.5, style === "octagonal" ? 1.9 : 2.4, sides]} /><Mat c={L.roof} glow={glow * 0.25} e={L.accent} rough={0.85} />
          </mesh>
          <Flag x={0} y={y0 + h + (style === "octagonal" ? 2.0 : 2.45)} z={0} c={L.accent} glow={glow} />
        </>
      )}
      {style === "octagonal" && [L.accent, L.roof, L.gold, p.tint("#4f9d8c"), p.tint("#c9486e"), L.accent].map((c, i) => {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        return <Pennant key={i} x={Math.sin(a) * rr * 1.18} y={y0 + h + 0.25} z={Math.cos(a) * rr * 1.18} c={c} a={-a} />;
      })}
      {/* the door */}
      <mesh position={[0, y0 + 0.5, rr * 1.04]} rotation={[-0.04, 0, 0]}><boxGeometry args={[0.5, 1.0, 0.08]} /><Mat c={L.wood} /></mesh>
      <mesh position={[0, y0 + 1.0, rr * 1.04]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.25, 0.25, 0.08, 10, 1, false, 0, Math.PI]} /><Mat c={L.wood} /></mesh>
    </group>
  );
}

/** Buildings of the Workshop that are not towers: house, pavilion, library, laboratory, custom. */
function HallBody({ b, p, L, s, glow, fill, handlers }: { b: CastleBuilding; p: Pal; L: Look; s: number; glow: number; fill: number; handlers: object }) {
  const ud = { tower: b.slug };
  const lit = fill > 0;
  const win = <meshStandardMaterial color={lit ? (p.dark ? p.gold : L.accent) : new THREE.Color("#6d655b")} emissive={p.gold} emissiveIntensity={p.dark && lit ? 1 : 0} />;
  const door = (z: number, y = 0) => (
    <group position={[0, y, z]}>
      <mesh position={[0, 0.42, 0]}><boxGeometry args={[0.46 * s, 0.84, 0.06]} /><Mat c={L.wood} /></mesh>
      <mesh position={[0, 0.84, 0]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.23 * s, 0.23 * s, 0.06, 10, 1, false, 0, Math.PI]} /><Mat c={L.wood} /></mesh>
    </group>
  );
  switch (b.building_type) {
    case "house": {
      const w = 2.1 * s, d = 1.7 * s, h = 1.35 * s;
      return (
        <group>
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow userData={ud} {...handlers}><boxGeometry args={[w, h, d]} /><Mat c={L.wall} glow={glow * 0.3} e={L.accent} /></mesh>
          <mesh position={[0, h + 0.5 * s, 0]} rotation={[0, 0, Math.PI / 2]} castShadow userData={ud} {...handlers}>
            <cylinderGeometry args={[0.98 * s, 0.98 * s, w + 0.3, 3, 1]} /><Mat c={L.roof} glow={glow * 0.25} e={L.accent} rough={0.85} />
          </mesh>
          <mesh position={[w * 0.28, h + 0.75 * s, -d * 0.18]} castShadow><boxGeometry args={[0.24, 0.7 * s, 0.24]} /><Mat c={L.trim} /></mesh>
          {door(d / 2 + 0.01)}
          {[-1, 1].map((k) => <mesh key={k} position={[k * w * 0.3, h * 0.58, d / 2 + 0.02]}><boxGeometry args={[0.28, 0.32, 0.04]} />{win}</mesh>)}
        </group>
      );
    }
    case "pavilion": {
      const r = 1.3 * s, h = 1.3 * s;
      return (
        <group>
          <mesh position={[0, 0.13, 0]} receiveShadow castShadow userData={ud} {...handlers}><cylinderGeometry args={[r * 1.12, r * 1.2, 0.26, 8]} /><Mat c={L.trim} /></mesh>
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
            return <mesh key={i} position={[Math.sin(a) * r * 0.92, 0.26 + h / 2, Math.cos(a) * r * 0.92]} castShadow userData={ud} {...handlers}>
              <cylinderGeometry args={[0.07, 0.08, h, 6]} /><Mat c={L.wall} glow={glow * 0.3} e={L.accent} />
            </mesh>;
          })}
          <mesh position={[0, 0.26 + h * 0.4, 0]} userData={ud} {...handlers}><cylinderGeometry args={[r * 0.55, r * 0.55, h * 0.8, 8]} /><Mat c={L.wall} glow={glow * 0.3} e={L.accent} /></mesh>
          <mesh position={[0, 0.26 + h + 0.1, 0]} castShadow><cylinderGeometry args={[r * 1.12, r * 1.05, 0.2, 8]} /><Mat c={L.trim} /></mesh>
          <mesh position={[0, 0.26 + h + 0.75, 0]} castShadow userData={ud} {...handlers}><coneGeometry args={[r * 1.3, 1.1 * s, 8]} /><Mat c={L.roof} glow={glow * 0.25} e={L.accent} rough={0.85} /></mesh>
          <mesh position={[0, 0.26 + h + 1.45 * s, 0]}><sphereGeometry args={[0.1, 8, 6]} /><Mat c={L.gold} rough={0.4} metalness={0.4} /></mesh>
          {door(r * 0.56, 0.26)}
        </group>
      );
    }
    case "library": {
      const w = 2.5 * s, d = 1.9 * s, h = 1.5 * s;
      return (
        <group>
          <mesh position={[0, 0.12, 0.2]} receiveShadow><boxGeometry args={[w + 0.4, 0.24, d + 0.8]} /><Mat c={L.trim} /></mesh>
          <mesh position={[0, 0.24 + h / 2, 0]} castShadow receiveShadow userData={ud} {...handlers}><boxGeometry args={[w, h, d]} /><Mat c={L.wall} glow={glow * 0.3} e={L.accent} /></mesh>
          {[-0.75, -0.25, 0.25, 0.75].map((k) => (
            <mesh key={k} position={[k * w * 0.55, 0.24 + h / 2, d / 2 + 0.3]} castShadow><cylinderGeometry args={[0.08, 0.09, h, 8]} /><Mat c={L.trim} /></mesh>
          ))}
          <mesh position={[0, 0.24 + h + 0.05, d / 2 + 0.2]} castShadow><boxGeometry args={[w * 0.95, 0.12, 0.6]} /><Mat c={L.trim} /></mesh>
          <mesh position={[0, 0.24 + h + 0.3, d / 2 + 0.2]} rotation={[0, 0, Math.PI / 2]} scale={[0.32, 1, 1]} castShadow>
            <cylinderGeometry args={[1.1 * s, 1.1 * s, 0.5, 3, 1]} /><Mat c={L.roof} />
          </mesh>
          <mesh position={[0, 0.24 + h, -0.1]} castShadow userData={ud} {...handlers}><cylinderGeometry args={[0.85 * s, 0.9 * s, 0.35, 12]} /><Mat c={L.trim} /></mesh>
          <mesh position={[0, 0.24 + h + 0.17, -0.1]} castShadow userData={ud} {...handlers}>
            <sphereGeometry args={[0.85 * s, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /><Mat c={L.accent} glow={glow * 0.3} rough={0.6} />
          </mesh>
          {[-1, 1].map((k) => <mesh key={k} position={[k * w * 0.32, 0.24 + h * 0.55, d / 2 + 0.01]}><boxGeometry args={[0.3, 0.5, 0.04]} />{win}</mesh>)}
          {door(d / 2 + 0.01, 0.24)}
        </group>
      );
    }
    case "lab": {
      const w = 2.1 * s, d = 1.6 * s, h = 1.4 * s;
      return (
        <group>
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow userData={ud} {...handlers}><boxGeometry args={[w, h, d]} /><Mat c={L.wall} glow={glow * 0.3} e={L.accent} /></mesh>
          <mesh position={[0, h + 0.08, 0]} castShadow><boxGeometry args={[w + 0.16, 0.16, d + 0.16]} /><Mat c={L.trim} /></mesh>
          <mesh position={[-w * 0.18, h + 0.16, 0.05]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[w * 0.4, d * 0.5]} />
            <meshStandardMaterial color={L.accent} emissive={L.accent} emissiveIntensity={p.dark ? 0.8 : 0.25} roughness={0.2} metalness={0.2} /></mesh>
          <mesh position={[w * 0.26, h + 0.16, -d * 0.1]} castShadow userData={ud} {...handlers}><cylinderGeometry args={[0.42 * s, 0.42 * s, 0.4, 10]} /><Mat c={L.trim} /></mesh>
          <mesh position={[w * 0.26, h + 0.36, -d * 0.1]} castShadow userData={ud} {...handlers}>
            <sphereGeometry args={[0.42 * s, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2]} /><Mat c={L.roof} rough={0.5} metalness={0.3} />
          </mesh>
          <mesh position={[-w * 0.4, h + 0.5, -d * 0.3]} castShadow><cylinderGeometry args={[0.1, 0.12, 0.9, 6]} /><Mat c={L.roof} /></mesh>
          {[-1, 1].map((k) => <mesh key={k} position={[k * w * 0.3, h * 0.55, d / 2 + 0.02]}><boxGeometry args={[0.4, 0.34, 0.04]} />{win}</mesh>)}
          {door(d / 2 + 0.01)}
        </group>
      );
    }
    default: {
      const w = 1.9 * s, h = 1.6 * s;
      return (
        <group>
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow userData={ud} {...handlers}><boxGeometry args={[w, h, w]} /><Mat c={L.wall} glow={glow * 0.3} e={L.accent} /></mesh>
          <mesh position={[0, h + 0.6 * s, 0]} rotation={[0, Math.PI / 4, 0]} castShadow userData={ud} {...handlers}><coneGeometry args={[w * 0.8, 1.2 * s, 4]} /><Mat c={L.roof} rough={0.85} /></mesh>
          <Flag x={0} y={h + 1.15 * s} z={0} c={L.accent} glow={glow} w={0.4} />
          {door(w / 2 + 0.01)}
        </group>
      );
    }
  }
}

/** A path from a building to the castle plateau, with a footbridge where it crosses the river. */
function PathTo({ b, p }: { b: CastleBuilding; p: Pal }) {
  const { x, z } = siteOf(b);
  const d = Math.hypot(x, z), r0 = bodyRadius(b) + 0.4;
  if (d < 8.5) return null;
  const ux = -x / d, uz = -z / d;
  const ax = x + ux * r0, az = z + uz * r0, bx = ux * -7.1, bz = uz * -7.1;
  const len = Math.hypot(bx - ax, bz - az), ang = Math.atan2(bz - az, bx - ax);
  let cross: [number, number] | null = null;
  for (let i = 0; i < 40 && !cross; i++) {
    const t1 = i / 40, t2 = (i + 1) / 40;
    const x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1, x2 = ax + (bx - ax) * t2, z2 = az + (bz - az) * t2;
    if (Math.sign(z1 - riverZ(x1)) !== Math.sign(z2 - riverZ(x2))) cross = [(x1 + x2) / 2, (z1 + z2) / 2];
  }
  return (
    <group>
      <mesh position={[(ax + bx) / 2, 0.035, (az + bz) / 2]} rotation={[-Math.PI / 2, 0, -ang]} receiveShadow>
        <planeGeometry args={[len, 0.7]} />
        <meshStandardMaterial color={p.path} roughness={1} />
      </mesh>
      {cross && (
        <group position={[cross[0], 0, cross[1]]} rotation={[0, -ang, 0]}>
          <mesh position={[0, 0.28, 0]} castShadow receiveShadow><boxGeometry args={[3.6, 0.12, 0.95]} /><meshStandardMaterial color={p.wood} roughness={0.9} flatShading /></mesh>
          {[-0.45, 0.45].map((o) => <mesh key={o} position={[0, 0.5, o]} castShadow><boxGeometry args={[3.6, 0.06, 0.06]} /><meshStandardMaterial color={p.wood} /></mesh>)}
          {[-1.4, 0, 1.4].flatMap((xx) => [-0.45, 0.45].map((o) => (
            <mesh key={`${xx}${o}`} position={[xx, 0.25, o]}><cylinderGeometry args={[0.05, 0.05, 0.5, 5]} /><meshStandardMaterial color={p.wood} /></mesh>
          )))}
        </group>
      )}
    </group>
  );
}

/** One building of the castle, whatever its type. */
function Building({ b, p, max, hover, highlight, setHover, onOpen, labels }: {
  b: CastleBuilding; p: Pal; max: number; hover: boolean; highlight: boolean; setHover: Hover;
  onOpen: (k: string) => void; labels: RefObject<HTMLDivElement>;
}) {
  const L = useLook(b, p);
  const site = siteOf(b);
  const s = SIZE[b.size] ?? 1;
  const fill = max ? b.count / max : 0;
  const glow = hover || highlight ? 0.35 : 0;
  const handlers = {
    onPointerOver: (e: Pointer) => { e.stopPropagation(); setHover(b.slug); },
    onPointerOut: () => setHover(null),
    onClick: (e: Pointer) => { e.stopPropagation(); onOpen(b.slug); },
  };
  const isTower = b.is_system || b.building_type === "tower";
  const h = b.is_system ? HEIGHT[b.slug] - (site.y0 - Y0) * 0.75 : 3.3 * s;
  const r = b.is_system ? 1.05 : 0.8 * s;
  const top = isTower ? site.y0 + h + (b.architecture_style === "slender" ? 4.6 : 3.4) : 3.2 * s;
  return (
    <group position={[site.x, 0, site.z]} userData={{ tower: b.slug }}>
      {!b.is_system && (
        <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <circleGeometry args={[bodyRadius(b) + 0.35, 12]} />
          <meshStandardMaterial color={p.path} roughness={1} />
        </mesh>
      )}
      <group rotation={[0, site.yaw, 0]}>
        <Lift on={hover || highlight}>
          {isTower
            ? <TowerBody b={b} p={p} L={L} y0={site.y0} h={h} r={r} fill={fill} glow={glow} handlers={handlers} />
            : <HallBody b={b} p={p} L={L} s={s} glow={glow} fill={fill} handlers={handlers} />}
        </Lift>
      </group>
      {p.dark && b.count > 0 && <pointLight position={[site.dir.x * (r + 0.8), site.y0 + 1.6, site.dir.z * (r + 0.8)]} color={p.gold} intensity={3} distance={5} decay={1.8} />}
      <Html portal={labels} position={[0, top, 0]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
        <div className={`whitespace-nowrap rounded-[6px] border border-line bg-surface/92 px-3 py-1.5 text-center shadow-sm backdrop-blur transition-[opacity,transform] duration-300 ${hover || highlight ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"}`}>
          <div className="font-display text-[20px] leading-none" style={{ color: b.is_system ? `var(--tower-${b.slug})` : b.accent_color }}>{b.name}</div>
          <div className="mt-1 text-[11.5px] text-muted">
            {highlight ? "Rilascia qui: sarà l'edificio proposto per questi file"
              : `${b.is_system ? "" : `${b.type_label}, `}${b.count === 0 ? "ancora vuoto" : `${b.count} ${b.count === 1 ? "documento" : "documenti"}`}, clicca per entrare`}
          </div>
        </div>
      </Html>
    </group>
  );
}

/** The point in front of a building's door, in world space. */
function doorOf(b: CastleBuilding) {
  const site = siteOf(b);
  const s = SIZE[b.size] ?? 1;
  const isTower = b.is_system || b.building_type === "tower";
  const depth = isTower ? (b.is_system ? (b.architecture_style === "square" ? 0.95 : b.architecture_style === "slender" ? 0.82 : 1.1) : 0.85 * s)
    : ({ house: 0.85, pavilion: 0.75, library: 1.25, lab: 0.8, custom: 0.95 } as Record<string, number>)[b.building_type] * s;
  const door = new THREE.Vector3(site.x, site.y0 + (b.building_type === "library" || b.building_type === "pavilion" ? 0.75 : 0.5), site.z)
    .add(site.dir.clone().multiplyScalar(depth));
  return { door, dir: site.dir };
}

interface Step { to: THREE.Vector3; look: THREE.Vector3; dur: number }
interface Flight { steps: Step[]; onStep?: (i: number) => void; done: () => void }

/** Camera: orbit limited to a pleasant range; a flight in steps (approach the door, pass through it). */
function Rig({ fly, reduce, controls }: { fly: Flight | null; reduce: boolean; controls: RefObject<OrbitControlsImpl | null> }) {
  const { camera } = useThree();
  const t0 = useRef<number | null>(null);
  const step = useRef(0);
  const from = useRef({ pos: new THREE.Vector3(), look: new THREE.Vector3() });
  useEffect(() => {
    if (!fly) return;
    t0.current = null; step.current = 0;
    from.current.pos.copy(camera.position);
    from.current.look.copy(controls.current?.target ?? new THREE.Vector3());
    if (reduce) fly.done();
  }, [fly, camera, controls, reduce]);
  useFrame(({ clock }) => {
    if (!fly || reduce) return;
    const st = fly.steps[step.current];
    if (!st) return;
    if (t0.current === null) { t0.current = clock.elapsedTime; fly.onStep?.(step.current); }
    const k = Math.min(1, (clock.elapsedTime - t0.current) / st.dur);
    const e = step.current === 0 ? (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2) : k * k;
    camera.position.lerpVectors(from.current.pos, st.to, e);
    const look = from.current.look.clone().lerp(st.look, e);
    camera.lookAt(look);
    if (controls.current) controls.current.target.copy(look);
    if (k >= 1) {
      from.current.pos.copy(st.to); from.current.look.copy(st.look);
      t0.current = null; step.current += 1;
      if (step.current >= fly.steps.length) fly.done();
    }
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
  const [, env] = useEnvironment();
  const p = usePalette(env);
  const lt = lightsFor(env, p.themeDark);
  const weak = useMemo(() => lowPower(), []);
  const [autoQuality, setQuality] = useState<"high" | "low">(weak ? "low" : "high");
  // Quality: "auto" adapts to the machine; the others are the user's choice.
  const quality = env.quality === "auto" ? autoQuality : env.quality === "performance" ? "low" : "high";
  const level = env.quality === "performance" || (env.quality === "auto" && autoQuality === "low") ? 0.3 : env.quality === "balanced" ? 0.6 : 1;
  const reduce = env.effects !== "full";
  const fogColor = lt.night ? (p.themeDark ? p.sky : new THREE.Color("#232a40")) : env.phase === "sunset" ? new THREE.Color("#f0c2a8")
    : env.phase === "morning" ? new THREE.Color("#f6e3d2") : p.sky;
  const skyTint = lt.night && !p.themeDark ? "linear-gradient(#141a2e, #2a3150 60%, #3a3d58)"
    : env.phase === "sunset" ? "linear-gradient(rgba(255,170,120,0.35), rgba(255,210,170,0.15) 55%, transparent)"
    : env.phase === "morning" ? "linear-gradient(rgba(255,220,190,0.3), transparent 60%)"
    : env.weather === "rain" || env.weather === "storm" ? "linear-gradient(rgba(90,100,120,0.35), transparent 70%)" : "none";
  const [hover, setHoverState] = useState<string | null>(null);
  const [fly, setFly] = useState<Flight | null>(null);
  const [fade, setFade] = useState(false);
  const [idle, setIdle] = useState(true);
  const max = Math.max(1, ...data.buildings.map((t) => t.count));
  const bySlug = useMemo(() => new Map(data.buildings.map((b) => [b.slug, b])), [data]);
  const avoid = useMemo(() => data.buildings.filter((b) => !b.is_system)
    .map((b) => [b.position.x, b.position.z, bodyRadius(b) + 0.3] as [number, number, number]), [data]);

  const setHover = useCallback((k: string | null) => {
    setHoverState(k);
    document.body.style.cursor = k ? "pointer" : "";
  }, []);
  useEffect(() => () => { document.body.style.cursor = ""; }, []);

  const open = useCallback((k: string) => {
    if (fly) return;
    const finish = () => { setFly(null); onOpen(k); };
    if (k === "keep") {
      const look = new THREE.Vector3(-0.3, Y0 + 0.8, 0.8);
      setFly({ steps: [{ to: new THREE.Vector3(-0.3, Y0 + 2.2, 7.6), look, dur: 0.85 }, { to: new THREE.Vector3(-0.3, Y0 + 0.8, 0.6), look: new THREE.Vector3(-0.3, Y0 + 0.8, -2), dur: 0.35 }],
        onStep: (i) => { if (i === 1) setFade(true); }, done: finish });
      return;
    }
    const b = bySlug.get(k);
    if (!b) return;
    const { door, dir } = doorOf(b);
    const out = dir.clone().multiplyScalar(-1);   // from the door toward the outside
    const approach = door.clone().add(dir.clone().multiplyScalar(3.4)).add(new THREE.Vector3(0, 1.1, 0));
    const look = door.clone().add(new THREE.Vector3(0, 0.25, 0));
    const through = door.clone().add(out.clone().multiplyScalar(0.6)).add(new THREE.Vector3(0, 0.25, 0));
    setFly({
      steps: [{ to: approach, look, dur: 0.85 }, { to: through, look: through.clone().add(out), dur: 0.38 }],
      onStep: (i) => { if (i === 1) setFade(true); }, done: finish,
    });
  }, [fly, onOpen, bySlug]);

  return (
    <div ref={wrap} className="relative h-full w-full" style={{ background: skyTint }} onPointerDown={() => { setIdle(false); pingInteractive(); }} onWheel={pingInteractive}>
      <Canvas frameloop={active ? "always" : "never"} dpr={[1, level === 1 ? 1.75 : level > 0.5 ? 1.25 : 1]} shadows={quality === "high"}
        camera={{ position: [24, 24, 30], fov: 30, near: 0.2, far: 180 }}
        gl={{ antialias: quality === "high", alpha: true, powerPreference: weak ? "low-power" : "default" }}
        onCreated={({ gl }) => { gl.shadowMap.type = THREE.PCFSoftShadowMap; }}>
        {env.quality === "auto" && <PerformanceMonitor onDecline={() => setQuality("low")} />}
        <AdaptiveDpr pixelated={false} />
        <fog attach="fog" args={[fogColor, lt.fog[0], lt.fog[1]]} />
        <hemisphereLight args={[lt.sky, lt.ground, lt.hemi]} />
        <ambientLight intensity={lt.amb} />
        <directionalLight position={[...lt.pos]} intensity={lt.sunI}
          color={lt.sun} castShadow={quality === "high"}
          shadow-mapSize={level === 1 ? [1536, 1536] : [1024, 1024]} shadow-camera-left={-24} shadow-camera-right={24} shadow-camera-top={24}
          shadow-camera-bottom={-24} shadow-bias={-0.0004} />
        <Land p={p} />
        <Trees p={p} count={Math.round(90 * Math.max(level, 0.5))} avoid={avoid} />
        <Atmosphere env={env} night={lt.night} level={level} chimney={[0.8, Y0 + 4.35, -0.9]}
          lanterns={[[-0.95, Y0, R + 0.9], [0.95, Y0, R + 0.9], [-1.05, 0.04, R + 4.6], [1.05, 0.04, R + 4.6], [-1.15, 0.04, 9.6], [1.15, 0.04, 9.6]]} />
        <Walls p={p} />
        <Keep p={p} onOpen={() => open("keep")} hover={hover === "keep"} setHover={(h) => setHover(h ? "keep" : null)} labels={labels} total={data.total} />
        <Inhabitants active={active} labels={labels} wood={p.wood} reduce={reduce} />
        {data.buildings.map((b) => (
          <group key={b.slug}>
            {!b.is_system && <PathTo b={b} p={p} />}
            <Building b={b} p={p} max={max} hover={hover === b.slug} highlight={dropTarget === b.slug}
              setHover={setHover} onOpen={open} labels={labels} />
          </group>
        ))}
        <OrbitControls ref={controls} enabled={!fly} enablePan={false} enableDamping dampingFactor={0.08}
          minDistance={18} maxDistance={62} minPolarAngle={0.6} maxPolarAngle={1.12}
          target={[-4.5, 1.2, 3]} autoRotate={idle && !reduce && !fly && !hover} autoRotateSpeed={0.35}
          onStart={() => setIdle(false)} />
        <Rig fly={fly} reduce={reduce} controls={controls} />
        <Picker ref={ref} controls={controls} />
      </Canvas>
      <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden" />
      <div aria-hidden className={`pointer-events-none absolute inset-0 bg-bg transition-opacity duration-300 ${fade ? "opacity-100" : "opacity-0"}`} />
    </div>
  );
});

export default Castle3D;
