// Low-poly inhabitants: one shared set of geometries, colours per inhabitant, procedural
// state animations (walk, read, write, map, talk, rest, idle). No skeletons, no assets to load.
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, type ThreeElements } from "@react-three/fiber";
import { AGENT_LOOK, type AgentId } from "../lib/residents";

export type Pose = "walk" | "read" | "write" | "map" | "talk" | "rest" | "idle";

const G = {
  robe: new THREE.CylinderGeometry(0.17, 0.3, 0.72, 8, 1),
  chest: new THREE.CylinderGeometry(0.15, 0.17, 0.26, 8, 1),
  head: new THREE.IcosahedronGeometry(0.13, 1),
  hair: new THREE.SphereGeometry(0.138, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55),
  beard: new THREE.ConeGeometry(0.09, 0.16, 6),
  arm: new THREE.CylinderGeometry(0.045, 0.05, 0.36, 6),
  hand: new THREE.IcosahedronGeometry(0.045, 0),
  book: new THREE.BoxGeometry(0.2, 0.03, 0.15),
  sheet: new THREE.PlaneGeometry(0.34, 0.24),
  quill: new THREE.ConeGeometry(0.015, 0.2, 4),
  hat: new THREE.ConeGeometry(0.16, 0.12, 8),
  goggles: new THREE.TorusGeometry(0.04, 0.012, 4, 8),
  lens: new THREE.TorusGeometry(0.06, 0.012, 4, 10),
  shadow: new THREE.CircleGeometry(0.28, 12),
};
const SKIN: Record<AgentId, string> = { callimaco: "#e6c6a4", archivist: "#f0d2b6", cartographer: "#c99a74", inventor: "#e9c09c", chronicler: "#d8ae8a", researcher: "#f2d6bf" };
const HAIR: Record<AgentId, string> = { callimaco: "#d9d4cc", archivist: "#3a2a22", cartographer: "#5a3b26", inventor: "#2b1d18", chronicler: "#8d8478", researcher: "#7a4a2a" };
const mats = new Map<string, THREE.MeshStandardMaterial>();
const mat = (c: string, rough = 0.85) => {
  const k = `${c}:${rough}`;
  if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: rough, flatShading: true }));
  return mats.get(k)!;
};
const PAPER = mat("#f3ead8", 0.95);
const SHADOW = new THREE.MeshBasicMaterial({ color: "#000", transparent: true, opacity: 0.18, depthWrite: false });

/** One inhabitant. `pose` drives the animation; `seed` de-synchronises neighbours. */
export function Figure({ id, pose = "idle", seed = 0, scale = 1, onClick, highlight = false, ...props }: {
  id: AgentId; pose?: Pose; seed?: number; scale?: number; onClick?: () => void; highlight?: boolean;
} & Pick<ThreeElements["group"], "position" | "rotation">) {
  const look = AGENT_LOOK[id];
  const body = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const prop = useRef<THREE.Group>(null);
  const robe = useMemo(() => mat(look.color, 0.9), [look.color]);
  const trim = useMemo(() => mat(look.accent, 0.7), [look.accent]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime + seed * 1.7;
    const b = body.current, h = head.current, l = armL.current, r = armR.current;
    if (!b || !h || !l || !r) return;
    let bob = 0, sway = 0, al = 0.15, ar = 0.15, hx = 0, hy = 0;
    if (pose === "walk") { bob = Math.abs(Math.sin(t * 6)) * 0.035; sway = Math.sin(t * 6) * 0.05; al = Math.sin(t * 6) * 0.5; ar = -al; }
    else if (pose === "read") { al = -1.05; ar = -1.05; hx = 0.35 + Math.sin(t * 0.7) * 0.05; hy = Math.sin(t * 0.4) * 0.12; }
    else if (pose === "write") { al = -0.9; ar = -1.1 + Math.sin(t * 9) * 0.08; hx = 0.45; hy = Math.sin(t * 0.5) * 0.08; }
    else if (pose === "map") { al = -0.7 + Math.sin(t * 0.8) * 0.2; ar = -1.2; hx = 0.5; hy = Math.sin(t * 0.6) * 0.3; }
    else if (pose === "talk") { al = -0.5 + Math.sin(t * 2.4) * 0.35; ar = 0.1 + Math.sin(t * 1.7) * 0.1; hy = Math.sin(t * 1.1) * 0.25; hx = Math.sin(t * 2.6) * 0.06; }
    else if (pose === "rest") { bob = Math.sin(t * 1.2) * 0.006; al = 0.05; ar = 0.05; hx = 0.25 + Math.sin(t * 0.3) * 0.04; }
    else { bob = Math.sin(t * 1.5) * 0.008; hy = Math.sin(t * 0.35) * 0.3; }
    b.position.y = bob;
    b.rotation.z = sway * 0.3;
    h.rotation.set(hx, hy, 0);
    l.rotation.x = al; r.rotation.x = ar;
    if (prop.current) prop.current.visible = pose === "read" || pose === "write" || pose === "map";
  });
  const book = pose === "write" || pose === "map" ? G.sheet : G.book;
  return (
    <group {...props} scale={scale} onClick={onClick ? (e) => { e.stopPropagation(); onClick(); } : undefined}
      onPointerOver={onClick ? () => { document.body.style.cursor = "pointer"; } : undefined}
      onPointerOut={onClick ? () => { document.body.style.cursor = ""; } : undefined}>
      <mesh geometry={G.shadow} material={SHADOW} rotation-x={-Math.PI / 2} position-y={0.005} />
      {highlight && <mesh rotation-x={-Math.PI / 2} position-y={0.008}><ringGeometry args={[0.3, 0.36, 24]} /><meshBasicMaterial color={look.color} transparent opacity={0.8} /></mesh>}
      <group ref={body}>
        <mesh geometry={G.robe} material={robe} position-y={0.36} castShadow />
        <mesh geometry={G.chest} material={robe} position-y={0.84} castShadow />
        <mesh position-y={0.62}><torusGeometry args={[0.215, 0.022, 4, 12]} /><primitive object={trim} attach="material" /></mesh>
        <group ref={armL} position={[-0.2, 0.92, 0]}>
          <mesh geometry={G.arm} material={robe} position-y={-0.17} />
          <mesh geometry={G.hand} material={mat(SKIN[id])} position-y={-0.36} />
        </group>
        <group ref={armR} position={[0.2, 0.92, 0]}>
          <mesh geometry={G.arm} material={robe} position-y={-0.17} />
          <mesh geometry={G.hand} material={mat(SKIN[id])} position-y={-0.36} />
        </group>
        <group ref={prop} position={[0, 0.72, 0.28]} rotation-x={pose === "read" ? -0.6 : -1.1}>
          <mesh geometry={book} material={pose === "read" ? trim : PAPER} />
          {pose === "write" && <mesh geometry={G.quill} material={PAPER} position={[0.12, 0.05, 0.04]} rotation-z={-0.6} />}
        </group>
        <group ref={head} position-y={1.1}>
          <mesh geometry={G.head} material={mat(SKIN[id])} castShadow />
          <mesh geometry={G.hair} material={mat(HAIR[id])} rotation-x={-0.25} position-z={-0.01} />
          {id === "callimaco" && <mesh geometry={G.beard} material={mat(HAIR[id])} position={[0, -0.12, 0.08]} rotation-x={Math.PI + 0.3} />}
          {id === "cartographer" && <mesh geometry={G.hat} material={trim} position-y={0.15} />}
          {id === "inventor" && <group position={[0, 0.05, 0.12]}><mesh geometry={G.goggles} material={mat("#3a3a3a")} position-x={-0.05} /><mesh geometry={G.goggles} material={mat("#3a3a3a")} position-x={0.05} /></group>}
          {id === "archivist" && <group position={[0, 0.01, 0.125]}><mesh geometry={G.goggles} material={mat("#2a2a2a")} position-x={-0.045} scale={0.8} /><mesh geometry={G.goggles} material={mat("#2a2a2a")} position-x={0.045} scale={0.8} /></group>}
          {id === "researcher" && <mesh geometry={G.lens} material={trim} position={[0.2, -0.25, 0.15]} />}
          {id === "chronicler" && <mesh geometry={G.quill} material={PAPER} position={[0.12, 0.12, -0.02]} rotation-z={-0.5} />}
        </group>
      </group>
    </group>
  );
}
