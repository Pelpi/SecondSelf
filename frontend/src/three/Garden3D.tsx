// The Knowledge Garden: one plant per area of knowledge, grouped in beds by building.
// The shape follows the stage (seed → sprout → plant → tree → branches; dormant, dry); wind sways the leaves.
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import { AdaptiveDpr, Html, OrbitControls } from "@react-three/drei";
import type { Plant } from "../lib/residents";
import { useActive } from "../lib/webgl";

const TRUNK = new THREE.MeshStandardMaterial({ color: "#6b4a32", roughness: 0.9, flatShading: true });
const SOIL = new THREE.MeshStandardMaterial({ color: "#5b4433", roughness: 1, flatShading: true });
const STONE = new THREE.MeshStandardMaterial({ color: "#a89f90", roughness: 1, flatShading: true });
const leafMat = (stage: string, hue: string) => new THREE.MeshStandardMaterial({
  color: stage === "dry" ? "#a8895a" : stage === "dormant" ? "#6f8a6a" : hue, roughness: 0.8, flatShading: true,
});
const HUES = ["#5f9a4e", "#6aa35a", "#4f8c5a", "#7aa04a", "#5a9470", "#83a95a"];

function PlantMesh({ p, selected, onPick, seed }: { p: Plant; selected: boolean; onPick: () => void; seed: number }) {
  const g = useRef<THREE.Group>(null);
  const leaves = useMemo(() => leafMat(p.stage, HUES[seed % HUES.length]), [p.stage, seed]);
  const size = Math.min(1.6, 0.55 + Math.log2(1 + p.metrics.documents) * 0.28);
  const growth = p.growth;
  useFrame(({ clock }) => {
    if (!g.current) return;
    const t = clock.elapsedTime + seed;
    const amp = p.stage === "dry" ? 0.005 : 0.025;
    g.current.rotation.z = Math.sin(t * 1.3) * amp;
    g.current.rotation.x = Math.cos(t * 1.1) * amp * 0.6;
  });
  const crowns = growth === "branches" ? 4 : growth === "tree" ? 2 : 1;
  return (
    <group onClick={(e) => { e.stopPropagation(); onPick(); }}
      onPointerOver={() => { document.body.style.cursor = "pointer"; }} onPointerOut={() => { document.body.style.cursor = ""; }}>
      <mesh material={SOIL} position-y={0.04}><cylinderGeometry args={[0.42, 0.5, 0.08, 8]} /></mesh>
      {selected && <mesh rotation-x={-Math.PI / 2} position-y={0.09}><ringGeometry args={[0.55, 0.64, 24]} /><meshBasicMaterial color="#d4ab62" /></mesh>}
      <group ref={g} position-y={0.08}>
        {growth === "seed" && <mesh material={leaves} position-y={0.08}><sphereGeometry args={[0.09, 6, 4]} /></mesh>}
        {growth === "sprout" && (
          <>
            <mesh material={TRUNK} position-y={0.15}><cylinderGeometry args={[0.015, 0.02, 0.3, 4]} /></mesh>
            <mesh material={leaves} position={[0.07, 0.3, 0]} rotation-z={-0.8} scale={[1, 0.35, 0.6]}><sphereGeometry args={[0.1, 6, 4]} /></mesh>
            <mesh material={leaves} position={[-0.07, 0.26, 0]} rotation-z={0.8} scale={[1, 0.35, 0.6]}><sphereGeometry args={[0.09, 6, 4]} /></mesh>
          </>
        )}
        {growth === "plant" && (
          <>
            <mesh material={TRUNK} position-y={0.25 * size}><cylinderGeometry args={[0.03, 0.045, 0.5 * size, 5]} /></mesh>
            <mesh material={leaves} position-y={0.6 * size}><icosahedronGeometry args={[0.32 * size, 0]} /></mesh>
          </>
        )}
        {(growth === "tree" || growth === "branches") && (
          <>
            <mesh material={TRUNK} position-y={0.45 * size}><cylinderGeometry args={[0.05, 0.09, 0.9 * size, 6]} /></mesh>
            {[...Array(crowns).keys()].map((i) => {
              const a = (i / crowns) * Math.PI * 2;
              const off = crowns > 1 ? 0.28 * size : 0;
              return <group key={i}>
                {crowns > 1 && <mesh material={TRUNK} position={[Math.cos(a) * off * 0.5, 0.85 * size, Math.sin(a) * off * 0.5]} rotation={[Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6]}><cylinderGeometry args={[0.02, 0.035, 0.4 * size, 4]} /></mesh>}
                <mesh material={leaves} position={[Math.cos(a) * off, (1.05 + (i % 2) * 0.15) * size, Math.sin(a) * off]}><icosahedronGeometry args={[(crowns > 1 ? 0.3 : 0.48) * size, 0]} /></mesh>
              </group>;
            })}
          </>
        )}
      </group>
      <Html position={[0, 0.3 + (growth === "tree" || growth === "branches" ? 1.6 : growth === "plant" ? 1.0 : 0.5) * size, 0]} center distanceFactor={9} zIndexRange={[10, 0]}>
        <button onClick={onPick} className="pointer-events-auto cursor-pointer whitespace-nowrap rounded-full bg-[rgba(255,250,240,0.88)] px-2 py-0.5 text-[11px] text-[#3a2f26] shadow-sm"
          style={{ outline: selected ? "2px solid #d4ab62" : undefined }}>{p.name}</button>
      </Html>
    </group>
  );
}

export default function Garden3D({ plants, selected, onPick, dark }: { plants: Plant[]; selected: string | null; onPick: (id: string) => void; dark: boolean }) {
  const [wrap, active] = useActive<HTMLDivElement>();
  const beds = useMemo(() => {
    const by = new Map<string, Plant[]>();
    for (const p of plants) by.set(p.tower, [...(by.get(p.tower) ?? []), p]);
    return [...by.entries()];
  }, [plants]);
  const cols = Math.ceil(Math.sqrt(beds.length));
  return (
    <div ref={wrap} className="h-full w-full">
      <Canvas frameloop={active ? "always" : "never"} dpr={[1, 1.5]} camera={{ position: [0, 9, 11], fov: 40 }} onPointerMissed={() => undefined}>
        <color attach="background" args={[dark ? "#141a16" : "#dfe8d6"]} />
        <fog attach="fog" args={[dark ? "#141a16" : "#dfe8d6", 14, 30]} />
        <hemisphereLight args={[dark ? "#a9b8d8" : "#fff4dc", dark ? "#1c2a1c" : "#6a7b4a", dark ? 0.55 : 1.0]} />
        <directionalLight position={[6, 10, 4]} intensity={dark ? 0.5 : 1.3} color={dark ? "#c9d6ff" : "#fff1d6"} />
        <mesh rotation-x={-Math.PI / 2} receiveShadow><circleGeometry args={[18, 24]} /><meshStandardMaterial color={dark ? "#24331f" : "#8fae6b"} roughness={1} flatShading /></mesh>
        {beds.map(([tower, ps], bi) => {
          const bx = (bi % cols - (cols - 1) / 2) * 6.2;
          const bz = (Math.floor(bi / cols) - (Math.ceil(beds.length / cols) - 1) / 2) * 6.2;
          const n = Math.ceil(Math.sqrt(ps.length));
          return (
            <group key={tower} position={[bx, 0, bz]}>
              <mesh material={STONE} position-y={0.06}><boxGeometry args={[n * 1.5 + 0.6, 0.12, n * 1.5 + 0.6]} /></mesh>
              <mesh material={SOIL} position-y={0.1}><boxGeometry args={[n * 1.5 + 0.2, 0.1, n * 1.5 + 0.2]} /></mesh>
              <Html position={[0, 0.2, (n * 1.5 + 0.6) / 2 + 0.35]} center distanceFactor={10} zIndexRange={[5, 0]}>
                <span className="whitespace-nowrap font-display text-[15px]" style={{ color: dark ? "#e6dcc8" : "#33402a" }}>{ps[0].tower_name}</span>
              </Html>
              {ps.map((p, i) => (
                <group key={p.id} position={[(i % n - (n - 1) / 2) * 1.5, 0.12, (Math.floor(i / n) - (Math.ceil(ps.length / n) - 1) / 2) * 1.5]}>
                  <PlantMesh p={p} seed={bi * 7 + i} selected={selected === p.id} onPick={() => onPick(p.id)} />
                </group>
              ))}
            </group>
          );
        })}
        <OrbitControls enablePan maxPolarAngle={1.3} minDistance={4} maxDistance={26} />
        <AdaptiveDpr pixelated={false} />
      </Canvas>
    </div>
  );
}
