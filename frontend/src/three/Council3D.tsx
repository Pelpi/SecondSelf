// The Council Chamber: a round table under a lantern, the inhabitants seated around it.
// The one whose contribution is selected speaks; the others listen. Click someone to hear them.
import { useMemo } from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import { AdaptiveDpr, Html, OrbitControls } from "@react-three/drei";
import { useRef } from "react";
import { AGENT_LOOK, type AgentId } from "../lib/residents";
import { useActive } from "../lib/webgl";
import { Figure } from "./Figures";

const SEATS: AgentId[] = ["callimaco", "archivist", "cartographer", "inventor", "chronicler", "researcher"];

function Lantern() {
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    if (light.current) light.current.intensity = 5.5 + Math.sin(clock.elapsedTime * 7) * 0.25 + Math.sin(clock.elapsedTime * 13) * 0.15;
  });
  return (
    <group position={[0, 2.6, 0]}>
      <mesh><cylinderGeometry args={[0.02, 0.02, 1.2]} /><meshStandardMaterial color="#3b2f26" /></mesh>
      <mesh position-y={-0.65}><octahedronGeometry args={[0.18, 0]} /><meshStandardMaterial color="#ffcf7a" emissive="#ffb347" emissiveIntensity={1.6} /></mesh>
      <pointLight ref={light} position-y={-0.7} color="#ffc58a" distance={9} decay={1.6} castShadow />
    </group>
  );
}

function Room({ dark }: { dark: boolean }) {
  const floor = useMemo(() => new THREE.MeshStandardMaterial({ color: dark ? "#3a3129" : "#b49a7c", roughness: 0.95, flatShading: true }), [dark]);
  const wall = useMemo(() => new THREE.MeshStandardMaterial({ color: dark ? "#2a2520" : "#d8c8ae", roughness: 1, side: THREE.BackSide, flatShading: true }), [dark]);
  return (
    <group>
      <mesh material={floor} rotation-x={-Math.PI / 2} receiveShadow><circleGeometry args={[6, 12]} /></mesh>
      <mesh material={wall} position-y={2.4}><cylinderGeometry args={[6, 6, 4.8, 12, 1, true]} /></mesh>
      {[...Array(12).keys()].map((i) => {
        const a = (i / 12) * Math.PI * 2;
        return <mesh key={i} position={[Math.cos(a) * 5.85, 2.9, Math.sin(a) * 5.85]} rotation-y={-a + Math.PI / 2}>
          <planeGeometry args={[0.7, 1.4]} /><meshStandardMaterial color={i % 3 === 0 ? "#f2c879" : "#5a4636"} emissive={i % 3 === 0 ? "#e7a94b" : "#000"} emissiveIntensity={i % 3 === 0 ? 0.35 : 0} side={THREE.DoubleSide} /></mesh>;
      })}
    </group>
  );
}

function Table() {
  return (
    <group>
      <mesh position-y={0.74} castShadow receiveShadow><cylinderGeometry args={[1.55, 1.55, 0.1, 18]} /><meshStandardMaterial color="#6b4630" roughness={0.7} flatShading /></mesh>
      <mesh position-y={0.36}><cylinderGeometry args={[0.18, 0.35, 0.72, 8]} /><meshStandardMaterial color="#4e3322" flatShading /></mesh>
      <mesh position={[0.1, 0.8, 0.05]} rotation-y={0.4}><boxGeometry args={[0.9, 0.012, 0.6]} /><meshStandardMaterial color="#efe2c4" roughness={1} /></mesh>
      <mesh position={[-0.6, 0.84, -0.3]}><cylinderGeometry args={[0.05, 0.05, 0.14, 8]} /><meshStandardMaterial color="#f1e7d2" /></mesh>
      <pointLight position={[-0.6, 1.0, -0.3]} color="#ffb766" intensity={0.8} distance={2.5} />
    </group>
  );
}

export default function Council3D({ speaking, present, onPick, dark }: {
  speaking: AgentId | null; present: AgentId[]; onPick: (id: AgentId) => void; dark: boolean;
}) {
  const [wrap, active] = useActive<HTMLDivElement>();
  return (
    <div ref={wrap} className="h-full w-full">
      <Canvas frameloop={active ? "always" : "never"} dpr={[1, 1.5]} shadows camera={{ position: [0, 3.4, 5.6], fov: 42 }}>
        <color attach="background" args={[dark ? "#17130f" : "#e9dcc6"]} />
        <fog attach="fog" args={[dark ? "#17130f" : "#e9dcc6", 7, 14]} />
        <ambientLight intensity={dark ? 0.35 : 0.7} />
        <hemisphereLight args={["#ffe9c7", "#3b2a1c", dark ? 0.35 : 0.6]} />
        <Room dark={dark} />
        <Table />
        <Lantern />
        {SEATS.map((id, i) => {
          const a = (i / SEATS.length) * Math.PI * 2 + Math.PI / 2;
          const x = Math.cos(a) * 2.15, z = Math.sin(a) * 2.15;
          const here = present.includes(id) || id === "callimaco";
          return (
            <group key={id} position={[x, 0, z]} rotation-y={-a - Math.PI / 2}>
              <mesh position={[0, 0.45, -0.32]}><boxGeometry args={[0.55, 0.9, 0.08]} /><meshStandardMaterial color="#5a3b28" flatShading /></mesh>
              <mesh position={[0, 0.42, 0]}><boxGeometry args={[0.55, 0.06, 0.5]} /><meshStandardMaterial color="#6b4630" flatShading /></mesh>
              {here && <Figure id={id} pose={speaking === id ? "talk" : id === "chronicler" ? "write" : "idle"} seed={i} position={[0, 0.1, 0.05]}
                onClick={() => onPick(id)} highlight={speaking === id} />}
              {here && (
                <Html position={[0, 1.65, 0]} center distanceFactor={7} zIndexRange={[10, 0]}>
                  <button onClick={() => onPick(id)} className="pointer-events-auto cursor-pointer whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium shadow-sm"
                    style={{ background: speaking === id ? AGENT_LOOK[id].color : "rgba(255,250,240,0.85)", color: speaking === id ? "#fff" : "#3a2f26", borderColor: AGENT_LOOK[id].color }}>
                    {AGENT_LOOK[id].name}
                  </button>
                </Html>
              )}
            </group>
          );
        })}
        <OrbitControls enablePan={false} minDistance={3.5} maxDistance={7.5} minPolarAngle={0.5} maxPolarAngle={1.25} target={[0, 0.9, 0]} />
        <AdaptiveDpr pixelated={false} />
      </Canvas>
    </div>
  );
}
