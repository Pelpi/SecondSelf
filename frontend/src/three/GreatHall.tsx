// The Great Hall of the Atrio: an original, abstract reading hall in the Hellenistic manner.
// Two colonnades recede toward a far wall; between the columns stand walnut cabinets, one per
// collection, and every scroll in a cabinet is a real document of that collection (when a
// collection is larger than a cabinet, one scroll stands for several and the label says so).
// The far wall is the Great Archive. A reading desk with a lamp sits in the nave.
// It is a visual anchor, not a place to walk through: hover a cabinet to read it, click to open.
// The render loop runs only while the hall is on screen; reduced motion keeps the camera still.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { AdaptiveDpr, Html, PerformanceMonitor } from "@react-three/drei";
import * as THREE from "three";
import { cssColor, ROOMS, type RoomKey } from "../lib/rooms";
import { lowPower, useActive, useThemeVersion } from "../lib/webgl";

export interface HallRoom { key: RoomKey; name: string; plain: string; hue: string; count: number }
export interface HallData { rooms: HallRoom[]; archive: number }

const COL_X = 3.4, COL_STEP = 3.3, COLS = 10, COL_H = 5.2, WALL_X = 5.0;
const rand = (seed: number) => { const x = Math.sin(seed * 12.9898) * 43758.5453; return x - Math.floor(x); };

// Where each collection's cabinet stands (between columns, facing the nave).
const PLACES: Record<Exclude<RoomKey, "archive">, { side: -1 | 1; z: number }> = {
  workshop: { side: -1, z: -1.65 }, ideas: { side: 1, z: -1.65 },
  reading: { side: -1, z: -8.25 }, personal: { side: 1, z: -8.25 },
  chronicle: { side: -1, z: -14.85 },
};

function tileTexture(line: string, base: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 260; i++) { // faint veining of the stone
    g.strokeStyle = `rgba(0,0,0,${0.015 + rand(i) * 0.02})`;
    g.beginPath(); g.moveTo(rand(i + 1) * 256, rand(i + 2) * 256); g.lineTo(rand(i + 3) * 256, rand(i + 4) * 256); g.stroke();
  }
  g.strokeStyle = line; g.lineWidth = 3; g.strokeRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(7, 22); t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Both colonnades with bases, capitals and the entablature: four draw calls. */
function Colonnades({ marble }: { marble: THREE.Color }) {
  const shafts = useRef<THREE.InstancedMesh>(null);
  const bases = useRef<THREE.InstancedMesh>(null);
  const caps = useRef<THREE.InstancedMesh>(null);
  const n = COLS * 2;
  useEffect(() => {
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const x = i < COLS ? -COL_X : COL_X, z = 3 - (i % COLS) * COL_STEP;
      m.makeTranslation(x, COL_H / 2 + 0.25, z); shafts.current!.setMatrixAt(i, m);
      m.makeTranslation(x, 0.12, z); bases.current!.setMatrixAt(i, m);
      m.makeTranslation(x, COL_H + 0.42, z); caps.current!.setMatrixAt(i, m);
    }
    for (const r of [shafts, bases, caps]) r.current!.instanceMatrix.needsUpdate = true;
  }, [n]);
  return (
    <group>
      <instancedMesh ref={shafts} args={[undefined, undefined, n]}>
        {/* slight entasis: narrower at the top; 20 sides read as fluting under raking light */}
        <cylinderGeometry args={[0.27, 0.32, COL_H, 20, 1]} />
        <meshStandardMaterial color={marble} roughness={0.55} flatShading />
      </instancedMesh>
      <instancedMesh ref={bases} args={[undefined, undefined, n]}>
        <boxGeometry args={[0.86, 0.24, 0.86]} />
        <meshStandardMaterial color={marble} roughness={0.6} />
      </instancedMesh>
      <instancedMesh ref={caps} args={[undefined, undefined, n]}>
        <boxGeometry args={[0.9, 0.34, 0.9]} />
        <meshStandardMaterial color={marble} roughness={0.6} />
      </instancedMesh>
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * COL_X, COL_H + 0.85, 3 - (COLS - 1) * COL_STEP / 2]}>
            <boxGeometry args={[1.0, 0.55, (COLS - 1) * COL_STEP + 1.2]} />
            <meshStandardMaterial color={marble} roughness={0.65} />
          </mesh>
          {/* the wall behind the colonnade */}
          <mesh position={[s * (WALL_X + 0.6), 3.4, -12]} rotation={[0, -s * Math.PI / 2, 0]}>
            <planeGeometry args={[40, 7]} />
            <meshStandardMaterial color={marble} roughness={0.9} side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** A walnut cabinet of scrolls. capacity cells, count scrolls (each standing for `per` documents). */
function Cabinet({ room, color, walnut, parchment, position, rotation, width, height, cols, rows, onOpen, labels, big }: {
  room: HallRoom; color: THREE.Color; walnut: THREE.Color; parchment: THREE.Color;
  position: [number, number, number]; rotation: number; width: number; height: number; cols: number; rows: number;
  onOpen: (k: RoomKey) => void; labels: RefObject<HTMLDivElement>; big?: boolean;
}) {
  const scrolls = useRef<THREE.InstancedMesh>(null);
  const [hover, setHover] = useState(false);
  const capacity = cols * rows;
  const per = Math.max(1, Math.ceil(room.count / capacity));
  const shown = Math.min(capacity, Math.ceil(room.count / per));
  const cellW = (width - 0.3) / cols, cellH = (height - 0.4) / rows;

  useEffect(() => {
    const mesh = scrolls.current;
    if (!mesh || !shown) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
    const c = new THREE.Color();
    for (let i = 0; i < shown; i++) {
      const col = i % cols, row = rows - 1 - Math.floor(i / cols);
      const x = -width / 2 + 0.15 + cellW * (col + 0.5) + (rand(i * 3.1) - 0.5) * cellW * 0.12;
      const y = 0.2 + cellH * (row + 0.35);
      const s = 0.85 + rand(i * 7.7) * 0.25;
      m.compose(new THREE.Vector3(x, y, 0.08 + rand(i) * 0.06), q, new THREE.Vector3(s, 1, s));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.copy(parchment).lerp(color, 0.22 + rand(i * 5.3) * 0.25));
    }
    mesh.count = shown;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [shown, cols, rows, width, cellW, cellH, color, parchment]);

  const enter = (e: { stopPropagation: () => void }) => { e.stopPropagation(); setHover(true); document.body.style.cursor = "pointer"; };
  const leave = () => { setHover(false); document.body.style.cursor = ""; };

  return (
    <group position={position} rotation={[0, rotation, 0]}>
      {/* carcass */}
      <mesh position={[0, height / 2, -0.25]} onPointerOver={enter} onPointerOut={leave} onClick={(e) => { e.stopPropagation(); onOpen(room.key); }}>
        <boxGeometry args={[width, height, 0.5]} />
        <meshStandardMaterial color={walnut} roughness={0.7} emissive={color} emissiveIntensity={hover ? 0.18 : 0} />
      </mesh>
      {/* shelves */}
      {Array.from({ length: rows + 1 }, (_, r) => (
        <mesh key={r} position={[0, 0.12 + cellH * r, 0.02]}>
          <boxGeometry args={[width, 0.05, 0.5]} />
          <meshStandardMaterial color={walnut} roughness={0.6} />
        </mesh>
      ))}
      {/* cornice of the cabinet with a pigment band of the collection */}
      <mesh position={[0, height + 0.08, -0.1]}><boxGeometry args={[width + 0.2, 0.16, 0.75]} /><meshStandardMaterial color={walnut} roughness={0.6} /></mesh>
      <mesh position={[0, height - 0.08, 0.27]}><boxGeometry args={[width, 0.07, 0.02]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={hover ? 0.6 : 0.15} /></mesh>
      {shown > 0 && (
        <instancedMesh ref={scrolls} args={[undefined, undefined, capacity]} onPointerOver={enter} onPointerOut={leave}
          onClick={(e) => { e.stopPropagation(); onOpen(room.key); }}>
          <cylinderGeometry args={[Math.min(0.11, cellW * 0.36), Math.min(0.11, cellW * 0.36), 0.42, 10]} />
          <meshStandardMaterial roughness={0.8} emissive={color} emissiveIntensity={hover ? 0.25 : 0} />
        </instancedMesh>
      )}
      <Html portal={labels} position={[0, height + 0.55, 0.3]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
        <div className={`whitespace-nowrap text-center transition-opacity duration-500 ${hover ? "opacity-100" : "opacity-0"}`}>
          <div className={`font-display leading-none text-fg ${big ? "text-[30px]" : "text-[24px]"}`}>{room.name}</div>
          <div className="mt-1 text-[12px] text-muted">
            {room.count === 0 ? "ancora vuoto" : `${room.count} ${room.count === 1 ? "documento" : "documenti"}`}{per > 1 ? `, un rotolo ogni ${per}` : ""}
          </div>
        </div>
      </Html>
    </group>
  );
}

/** The reading desk in the nave, with its lamp. */
function Desk({ walnut, parchment, lampColor, dark }: { walnut: THREE.Color; parchment: THREE.Color; lampColor: THREE.Color; dark: boolean }) {
  const flame = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    if (flame.current && dark) flame.current.intensity = 9 + Math.sin(clock.elapsedTime * 2.1) * 0.6 + Math.sin(clock.elapsedTime * 5.3) * 0.3;
  });
  return (
    <group position={[0, 0, -7]}>
      {/* a lectern on two trestles, so the light passes under it */}
      {[-0.7, 0.7].map((x) => <mesh key={x} position={[x, 0.5, 0]}><boxGeometry args={[0.14, 1.0, 0.75]} /><meshStandardMaterial color={walnut} roughness={0.65} /></mesh>)}
      <mesh position={[0, 1.04, 0]}><boxGeometry args={[2.0, 0.08, 1.05]} /><meshStandardMaterial color={walnut} roughness={0.5} /></mesh>
      {/* an open codex */}
      <mesh position={[-0.23, 1.11, 0.05]} rotation={[-0.15, 0, 0.08]}><boxGeometry args={[0.44, 0.03, 0.58]} /><meshStandardMaterial color={parchment} roughness={0.9} /></mesh>
      <mesh position={[0.23, 1.11, 0.05]} rotation={[-0.15, 0, -0.08]}><boxGeometry args={[0.44, 0.03, 0.58]} /><meshStandardMaterial color={parchment} roughness={0.9} /></mesh>
      {/* the oil lamp */}
      <mesh position={[0.72, 1.16, -0.15]}><sphereGeometry args={[0.09, 14, 10]} /><meshStandardMaterial color={lampColor} emissive={lampColor} emissiveIntensity={dark ? 2.2 : 0.4} /></mesh>
      <pointLight ref={flame} position={[0.72, 1.45, -0.15]} color={lampColor} intensity={dark ? 9 : 0} distance={9} decay={1.6} />
    </group>
  );
}

/** Dust in the air, drifting slowly through the light. */
function Dust({ count, color, reduce }: { count: number; color: THREE.Color; reduce: boolean }) {
  const pts = useRef<THREE.Points>(null);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      p[i * 3] = (rand(i) - 0.5) * 6; p[i * 3 + 1] = rand(i + 0.3) * 5.5; p[i * 3 + 2] = 2 - rand(i + 0.6) * 22;
    }
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    return g;
  }, [count]);
  useFrame((_, dt) => {
    if (reduce || !pts.current) return;
    pts.current.rotation.y += dt * 0.004;
    pts.current.position.y = Math.sin(performance.now() / 9000) * 0.15;
  });
  return (
    <points ref={pts} geometry={geo}>
      <pointsMaterial color={color} size={0.025} sizeAttenuation transparent opacity={0.55} depthWrite={false} />
    </points>
  );
}

/** Shafts of daylight from high openings (day) or faint lamp haze (night). */
function Shafts({ color, dark }: { color: THREE.Color; dark: boolean }) {
  return (
    <group>
      {[-2.5, -9.1, -15.7].map((z, i) => (
        <mesh key={z} position={[1.4, 3.3, z]} rotation={[0, 0, 0.42]}>
          <boxGeometry args={[1.1, 8.5, 1.4]} />
          <meshBasicMaterial color={color} transparent opacity={dark ? 0.018 : 0.07 - i * 0.012} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      ))}
    </group>
  );
}

/** Camera: fixed composition with a gentle breathing drift and a little pointer parallax. */
function Rig({ reduce }: { reduce: boolean }) {
  const { camera, size } = useThree();
  const look = useMemo(() => new THREE.Vector3(0, 2.2, -24), []);
  useEffect(() => {
    // put the vanishing point right of centre on wide screens, so the welcome text has room
    const shift = size.width > 900 ? -size.width * 0.17 : 0;
    (camera as THREE.PerspectiveCamera).setViewOffset(size.width, size.height, shift, 0, size.width, size.height);
    camera.updateProjectionMatrix();
  }, [camera, size]);
  useFrame(({ pointer, clock }, dt) => {
    const t = reduce ? 0 : clock.elapsedTime;
    const px = reduce ? 0 : pointer.x * 0.35, py = reduce ? 0 : pointer.y * 0.15;
    const k = Math.min(1, dt * 1.5);
    camera.position.x += (px + Math.sin(t * 0.07) * 0.25 - camera.position.x) * k;
    camera.position.y += (2.1 + py - camera.position.y) * k;
    camera.position.z += (7.2 + Math.sin(t * 0.05) * 0.5 - camera.position.z) * k;
    camera.lookAt(look);
  });
  return null;
}

export default function GreatHall({ data, onOpen }: { data: HallData; onOpen: (k: RoomKey) => void }) {
  const [ref, active] = useActive<HTMLDivElement>();
  // Labels render into this empty layer, never inside the canvas wrapper (React would fail to unmount it).
  const labels = useRef<HTMLDivElement>(null!);
  const themeV = useThemeVersion();
  const [dprMax, setDprMax] = useState(1.5);
  const reduce = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const dark = document.documentElement.classList.contains("dark");
  const pal = useMemo(() => {
    const room = new Map<RoomKey, THREE.Color>();
    for (const r of ROOMS) room.set(r.key, new THREE.Color(cssColor(r.hue)));
    return {
      room,
      bg: cssColor("var(--bg)"),
      marble: new THREE.Color(dark ? "#b5aa94" : "#ddd3be"),
      walnut: new THREE.Color(dark ? "#4a3626" : "#6b4d36"),
      parchment: new THREE.Color("#e8ddc6"),
      lamp: new THREE.Color("#ffbf73"),
      sun: new THREE.Color("#fff1d6"),
      floor: tileTexture(dark ? "rgba(0,0,0,0.35)" : "rgba(90,70,45,0.22)", dark ? "#8f8673" : "#d9cfba"),
    };
  }, [themeV]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => pal.floor.dispose(), [pal]);

  const archiveRoom: HallRoom = { key: "archive", name: "Il Grande Archivio", plain: "Tutta la collezione", hue: "var(--room-archive)", count: data.archive };

  return (
    <div ref={ref} className="relative h-full w-full" aria-hidden>
      <Canvas frameloop={active ? "always" : "never"} dpr={[1, dprMax]} camera={{ position: [0, 2.1, 7.2], fov: 52, near: 0.1, far: 60 }}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}>
        <PerformanceMonitor onDecline={() => setDprMax(1)} />
        <AdaptiveDpr pixelated={false} />
        <fog attach="fog" args={[pal.bg, dark ? 9 : 14, dark ? 30 : 40]} />
        <ambientLight intensity={dark ? 0.16 : 0.55} />
        <hemisphereLight args={[dark ? "#ffe2b8" : "#fff6e6", dark ? "#171613" : "#cbbd9f", dark ? 0.35 : 0.9]} />
        {!dark && <directionalLight position={[-6, 12, 4]} intensity={2.1} color={pal.sun} />}
        {dark && [-1.5, -11, -20].map((z) => (
          <pointLight key={z} position={[0, 4.6, z]} color={pal.lamp} intensity={14} distance={13} decay={1.5} />
        ))}
        <Rig reduce={reduce} />

        {/* floor */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -12]}>
          <planeGeometry args={[14, 44]} />
          <meshStandardMaterial map={pal.floor} roughness={dark ? 0.45 : 0.6} metalness={0.05} />
        </mesh>
        <Colonnades marble={pal.marble} />

        {data.rooms.filter((r) => r.key !== "archive").map((r) => {
          const p = PLACES[r.key as Exclude<RoomKey, "archive">];
          return (
            <Cabinet key={r.key} room={r} color={pal.room.get(r.key)!} walnut={pal.walnut} parchment={pal.parchment}
              position={[p.side * WALL_X, 0, p.z]} rotation={-p.side * Math.PI / 2} width={2.6} height={3.9} cols={8} rows={5}
              onOpen={onOpen} labels={labels} />
          );
        })}
        {/* the far wall: the Great Archive */}
        <mesh position={[0, 3.4, -27.6]}><planeGeometry args={[14, 7]} /><meshStandardMaterial color={pal.marble} roughness={0.9} /></mesh>
        <Cabinet room={archiveRoom} color={pal.room.get("archive")!} walnut={pal.walnut} parchment={pal.parchment}
          position={[0, 0, -27]} rotation={0} width={5.4} height={4.6} cols={16} rows={6} onOpen={onOpen} labels={labels} big />

        <Desk walnut={pal.walnut} parchment={pal.parchment} lampColor={pal.lamp} dark={dark} />
        <Shafts color={dark ? pal.lamp : pal.sun} dark={dark} />
        <Dust count={lowPower() ? 160 : 420} color={dark ? pal.lamp : pal.sun} reduce={reduce} />
      </Canvas>
      <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden" />
    </div>
  );
}
