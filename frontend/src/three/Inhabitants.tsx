// The inhabitants in the square in front of the castle (the courtyard is hidden by the walls from the usual view). What they do follows their real state, read from /api/residents:
//   working → at their workplace, in the pose of their task (reading, writing, studying maps…)
//   queued  → walking to their workplace
//   idle    → strolling and resting; the tooltip says plainly that no task is running.
// Animation never implies work that is not happening. Cheap: six figures, shared geometry, one poll.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { useNavigate } from "react-router-dom";
import { Figure, type Pose } from "./Figures";
import { residents, AGENT_LOOK, type Agent, type AgentId } from "../lib/residents";

const Y = 0.04;                       // the square in front of the castle, between the ramp and the bridge
const SCALE = 0.5;
const SPEED = 0.5;                    // units per second
// The square is open ground: the band runs across it, on both sides of the road.
const W: [number, number][] = [[-3.8, 8.7], [-2.6, 9.1], [-1.2, 9.25], [0, 9.2], [1.2, 9.25], [2.6, 9.1], [3.8, 8.7]];
// Workplaces: where each resident works, facing the square (0 = toward the bridge and the viewer).
const WORK: Record<AgentId, { at: [number, number]; face: number }> = {
  callimaco: { at: [0, 8.5], face: 0 },                 // at the foot of the ramp, welcoming
  archivist: { at: [-1.5, 8.45], face: 0 },
  chronicler: { at: [-3.0, 8.6], face: 0.3 },
  cartographer: { at: [1.5, 8.45], face: 0 },
  inventor: { at: [2.9, 8.55], face: -0.3 },
  researcher: { at: [-4.1, 9.3], face: 0.6 },
};
const TABLE: Partial<Record<AgentId, [number, number]>> = {
  archivist: [-1.5, 8.77], chronicler: [-2.9, 8.9], cartographer: [1.5, 8.77], inventor: [2.8, 8.85],
};
const POSES: Record<string, Pose> = { read: "read", write: "write", map: "map", talk: "talk", rest: "rest", walk: "walk", idle: "idle" };
const ORDER: AgentId[] = ["callimaco", "archivist", "cartographer", "inventor", "chronicler", "researcher"];

const nearest = (x: number, z: number) => W.reduce((best, w, i) => (Math.hypot(w[0] - x, w[1] - z) < Math.hypot(W[best][0] - x, W[best][1] - z) ? i : best), 0);
/** Route from a point to a point along the band (never through the keep). */
function route(from: [number, number], to: [number, number]): [number, number][] {
  const a = nearest(...from), b = nearest(...to);
  const mid: [number, number][] = [];
  for (let i = a; i !== b; i += a < b ? 1 : -1) mid.push(W[i]);
  mid.push(W[b]);
  return [...mid, to];
}

/** Pings the backend while the 3D view is being moved: background work waits (one heavy thing at a time). */
let lastPing = 0;
export function pingInteractive() {
  const now = Date.now();
  if (now - lastPing < 15000) return;
  lastPing = now;
  residents.interactive(true).catch(() => undefined);
}

function Inhabitant({ a, seed, labels, reduce }: { a: Agent; seed: number; labels: RefObject<HTMLDivElement>; reduce: boolean }) {
  const nav = useNavigate();
  const g = useRef<THREE.Group>(null);
  const work = WORK[a.id];
  const state = a.enabled === false ? "idle" : a.status.state;
  const [pose, setPose] = useState<Pose>("idle");
  const [hover, setHover] = useState(false);
  const sim = useRef({
    pos: new THREE.Vector2(...(state === "idle" ? W[seed % W.length] : work.at)),
    path: [] as [number, number][], wait: 1 + seed, goal: "" as string, face: work.face,
  });

  // A new state gives a new goal.
  useEffect(() => {
    const s = sim.current;
    if (state === "idle") { s.goal = "stroll"; s.path = []; s.wait = 0.5 + (seed % 3); return; }
    s.goal = "work";
    if (reduce) { s.pos.set(...work.at); s.path = []; return; }
    s.path = route([s.pos.x, s.pos.y], work.at);
  }, [state, seed, reduce, work.at]);

  useFrame((_, dtRaw) => {
    const s = sim.current, grp = g.current;
    if (!grp) return;
    const dt = Math.min(dtRaw, 0.1);
    let next: Pose;
    if (s.path.length) {
      const [tx, tz] = s.path[0];
      const dx = tx - s.pos.x, dz = tz - s.pos.y, d = Math.hypot(dx, dz);
      const step = SPEED * (s.goal === "stroll" ? 0.6 : 1) * dt;
      if (d <= step) { s.pos.set(tx, tz); s.path.shift(); }
      else { s.pos.x += (dx / d) * step; s.pos.y += (dz / d) * step; s.face = Math.atan2(dx, dz); }
      next = "walk";
    } else if (s.goal === "work") {
      s.face = work.face;
      next = state === "working" ? POSES[a.pose] ?? "read" : "idle";
    } else {
      // stroll: rest a little, then walk to another point of the band
      s.wait -= dt;
      next = s.wait > 2.5 && seed % 2 ? "rest" : "idle";
      if (s.wait <= 0 && !reduce) {
        const target = W[Math.floor(Math.random() * W.length)];
        s.path = route([s.pos.x, s.pos.y], [target[0] + (Math.random() - 0.5) * 0.3, target[1] + (Math.random() - 0.5) * 0.3]);
        s.wait = 4 + Math.random() * 6;
      }
    }
    grp.position.set(s.pos.x, Y, s.pos.y);
    grp.rotation.y = THREE.MathUtils.lerp(grp.rotation.y, s.face, 0.12);
    if (next !== pose) setPose(next);
  });

  const look = AGENT_LOOK[a.id];
  const doing = state === "working" ? a.status.label : state === "queued" ? `In cammino verso il lavoro: ${a.status.label}` : "Nessun compito in corso";
  return (
    <group ref={g}>
      <group onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = "pointer"; }}
        onPointerOut={() => { setHover(false); document.body.style.cursor = ""; }}
        onClick={(e) => { e.stopPropagation(); nav(`/residents/${a.id}`); }}>
        <Figure id={a.id} pose={pose} seed={seed} scale={SCALE} highlight={hover} />
        {/* a generous invisible target: the figures are small at castle scale */}
        <mesh position={[0, 0.25, 0]} visible={false}><cylinderGeometry args={[0.22, 0.22, 0.6, 6]} /></mesh>
      </group>
      {hover && (
        <Html portal={labels} position={[0, 0.75, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
          <div className="w-max max-w-[240px] rounded-[6px] border border-line bg-surface/95 px-2.5 py-1.5 text-[12px] shadow-md">
            <div className="font-medium" style={{ color: look.color }}>{a.name} <span className="font-normal text-subtle">· {a.title}</span></div>
            <div className="text-muted">{doing}</div>
          </div>
        </Html>
      )}
    </group>
  );
}

/** Small worktables where the residents work: always there, so the courtyard reads as a place of work. */
function Tables({ color }: { color: THREE.Color }) {
  return (
    <>
      {Object.values(TABLE).map(([x, z], i) => (
        <group key={i} position={[x, Y, z]}>
          <mesh position={[0, 0.17, 0]} castShadow><boxGeometry args={[0.34, 0.03, 0.24]} /><meshStandardMaterial color={color} roughness={0.9} flatShading /></mesh>
          {[-0.14, 0.14].map((dx) => <mesh key={dx} position={[dx, 0.08, 0]}><boxGeometry args={[0.03, 0.16, 0.2]} /><meshStandardMaterial color={color} roughness={0.9} /></mesh>)}
        </group>
      ))}
    </>
  );
}

export function Inhabitants({ active, labels, wood, reduce }: { active: boolean; labels: RefObject<HTMLDivElement>; wood: THREE.Color; reduce: boolean }) {
  const [agents, setAgents] = useState<Agent[] | null>(null);
  useEffect(() => {
    if (!active) return;
    let gone = false;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      residents.overview().then((r) => { if (!gone) setAgents(r.agents); }, () => undefined);
    };
    load();
    const iv = setInterval(load, 15000);
    return () => { gone = true; clearInterval(iv); };
  }, [active]);
  const list = useMemo(() => (agents ?? []).slice().sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id)), [agents]);
  if (!agents) return null;
  return (
    <group>
      <Tables color={wood} />
      {list.map((a, i) => <Inhabitant key={a.id} a={a} seed={i} labels={labels} reduce={reduce} />)}
    </group>
  );
}
