// The castle's atmosphere: light for the time of day, sky (stars, moon), clouds, rain, snow, lightning,
// chimney smoke, night lanterns, a few birds, and the shared "wind" and "water" clocks used by shaders.
// Everything is procedural and cheap: one Points/LineSegments per effect, counts scaled by quality.
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import type { Env } from "../lib/environment";

/** Shared animation state, read by materials patched with `animateWater` / `animateWind`. */
export const AMBIENT = { time: { value: 0 }, wind: { value: 0.6 } };
export const windOf = (env: Env) => (env.weather === "storm" ? 2.2 : env.weather === "rain" || env.weather === "snow" ? 1.2 : env.weather === "clouds" ? 0.9 : 0.55);

/** Advances the shared clock (stops when effects are off). */
export function AmbientClock({ env }: { env: Env }) {
  AMBIENT.wind.value = windOf(env);
  useFrame((_, dt) => { if (env.effects !== "off") AMBIENT.time.value += Math.min(dt, 0.1) * (env.effects === "reduced" ? 0.4 : 1); });
  return null;
}

/** Flowing water: moving bright crests computed from world position (no textures). */
export function animateWater(m: THREE.Material, speed = 1) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = AMBIENT.time;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWp;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWp;\nuniform float uTime;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        float t = uTime * ${speed.toFixed(2)};
        float w = sin(vWp.x * 1.7 + vWp.z * 0.9 - t * 1.6) * sin(vWp.z * 2.3 - vWp.x * 0.4 + t * 0.9);
        float fall = sin(vWp.y * 9.0 + t * 7.0 + sin(vWp.x * 3.0 + vWp.z * 3.0) * 2.0);
        diffuseColor.rgb += smoothstep(0.55, 1.0, w) * 0.11 + smoothstep(0.7, 1.0, fall) * 0.12 * step(vWp.y, -0.05);`);
  };
  m.customProgramCacheKey = () => `water${speed}`;
  return m;
}

/** Wind: sways vertices by their height above the instance (tree crowns, banners). */
export function animateWind(m: THREE.Material, amount = 0.05) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = AMBIENT.time;
    sh.uniforms.uWind = AMBIENT.wind;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uWind;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 seed = instanceMatrix[3].xz;
        #else
          vec2 seed = vec2(0.0);
        #endif
        float h = max(position.y + 0.6, 0.0);
        float s = sin(uTime * (1.3 + uWind * 0.6) + seed.x * 0.7 + seed.y * 0.5);
        transformed.x += s * ${amount.toFixed(3)} * uWind * h;
        transformed.z += cos(uTime * 1.1 + seed.y) * ${(amount * 0.6).toFixed(3)} * uWind * h;`);
  };
  m.customProgramCacheKey = () => `wind${amount}`;
  return m;
}

/** Light for the time of day and the weather. */
export function lightsFor(env: Env, themeDark: boolean) {
  const night = env.phase === "night" || themeDark;
  const grey = env.weather === "rain" || env.weather === "storm" || env.weather === "snow" || env.weather === "fog" ? 0.72 : env.weather === "clouds" ? 0.85 : 1;
  const base = {
    morning: { sky: "#ffe7cf", ground: "#e2bfc4", hemi: 1.0, sun: "#ffd9b0", sunI: 1.6, pos: [18, 12, 10] as const, amb: 0.28 },
    day: { sky: "#fff3e2", ground: "#e8c3c4", hemi: 1.15, sun: "#fff0da", sunI: 2.1, pos: [-10, 24, 14] as const, amb: 0.3 },
    sunset: { sky: "#ffc9a3", ground: "#c99aa9", hemi: 0.85, sun: "#ffa66b", sunI: 1.7, pos: [-22, 8, 6] as const, amb: 0.22 },
    night: { sky: "#8ea3c2", ground: "#1a1d22", hemi: 0.5, sun: "#a9bbdd", sunI: 0.6, pos: [-14, 22, -8] as const, amb: 0.14 },
  }[night ? "night" : env.phase];
  const fog = env.weather === "fog" ? [28, 75] : env.weather === "storm" || env.weather === "rain" || env.weather === "snow" ? [30, 80] : night ? [44, 95] : [50, 110];
  return { ...base, hemi: base.hemi * grey, sunI: base.sunI * grey, night, fog: fog as [number, number] };
}

const box = (n: number, w: number, h: number, y0: number) => {
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = (Math.random() - 0.5) * w; a[i * 3 + 1] = y0 + Math.random() * h; a[i * 3 + 2] = (Math.random() - 0.5) * w; }
  return a;
};

function Stars({ count }: { count: number }) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry(), a = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const th = Math.random() * Math.PI * 2, ph = Math.random() * 0.42 * Math.PI, r = 120;
      a[i * 3] = Math.cos(th) * Math.sin(ph) * r; a[i * 3 + 1] = Math.cos(ph) * r * 0.6 + 10; a[i * 3 + 2] = Math.sin(th) * Math.sin(ph) * r;
    }
    g.setAttribute("position", new THREE.BufferAttribute(a, 3));
    return g;
  }, [count]);
  return <points geometry={geo}><pointsMaterial color="#f4f1ff" size={0.5} sizeAttenuation fog={false} transparent opacity={0.85} /></points>;
}

function Moon() {
  return (
    <group position={[-40, 46, -60]}>
      <mesh><icosahedronGeometry args={[3.2, 1]} /><meshBasicMaterial color="#f5efd8" fog={false} /></mesh>
      <mesh><sphereGeometry args={[6, 16, 12]} /><meshBasicMaterial color="#f5efd8" transparent opacity={0.08} fog={false} depthWrite={false} /></mesh>
    </group>
  );
}

/** Low-poly cloud clusters drifting slowly with the wind. */
function Clouds({ count, dark, rainy }: { count: number; dark: boolean; rainy: boolean }) {
  const g = useRef<THREE.Group>(null);
  const clouds = useMemo(() => [...Array(count).keys()].map((i) => ({
    x: (Math.random() - 0.5) * 70, z: (Math.random() - 0.5) * 60, y: 15 + Math.random() * 6, s: 1.5 + Math.random() * 1.6,
    puffs: [...Array(4).keys()].map((k) => [k * 1.1 - 1.6 + Math.random() * 0.4, Math.random() * 0.5, Math.random() * 0.8 - 0.4, 0.9 + Math.random() * 0.6] as const), i,
  })), [count]);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: rainy ? (dark ? "#4a5063" : "#b8b9c4") : dark ? "#5d6580" : "#fffaf2", roughness: 1, flatShading: true, transparent: true, opacity: 0.92 }), [dark, rainy]);
  useFrame((_, dt) => {
    g.current?.children.forEach((c) => { c.position.x += dt * 0.35 * AMBIENT.wind.value; if (c.position.x > 40) c.position.x = -40; });
  });
  return (
    <group ref={g}>
      {clouds.map((c) => (
        <group key={c.i} position={[c.x, c.y, c.z]} scale={c.s}>
          {c.puffs.map(([x, y, z, s], k) => <mesh key={k} material={mat} position={[x, y, z]} scale={s}><icosahedronGeometry args={[1, 0]} /></mesh>)}
        </group>
      ))}
    </group>
  );
}

/** Rain as short falling segments; snow as slow drifting points. Recycled in a box around the castle. */
function Precipitation({ kind, count }: { kind: "rain" | "snow"; count: number }) {
  const ref = useRef<THREE.BufferGeometry>(null);
  const pos = useMemo(() => {
    if (kind === "snow") return box(count, 44, 22, 0);
    const a = new Float32Array(count * 6), b = box(count, 44, 22, 0);
    for (let i = 0; i < count; i++) { a.set([b[i * 3], b[i * 3 + 1], b[i * 3 + 2], b[i * 3] + 0.05, b[i * 3 + 1] + 0.5, b[i * 3 + 2]], i * 6); }
    return a;
  }, [kind, count]);
  useFrame((_, dtRaw) => {
    const g = ref.current; if (!g) return;
    const dt = Math.min(dtRaw, 0.1), a = g.attributes.position.array as Float32Array;
    if (kind === "snow") {
      for (let i = 0; i < count; i++) {
        a[i * 3 + 1] -= dt * 1.1; a[i * 3] += Math.sin(AMBIENT.time.value + i) * dt * 0.3 * AMBIENT.wind.value;
        if (a[i * 3 + 1] < 0) a[i * 3 + 1] += 22;
      }
    } else {
      for (let i = 0; i < count; i++) {
        const d = dt * 18;
        a[i * 6 + 1] -= d; a[i * 6 + 4] -= d;
        if (a[i * 6 + 1] < 0) { a[i * 6 + 1] += 22; a[i * 6 + 4] += 22; }
      }
    }
    g.attributes.position.needsUpdate = true;
  });
  return kind === "snow" ? (
    <points><bufferGeometry ref={ref}><bufferAttribute attach="attributes-position" args={[pos, 3]} /></bufferGeometry>
      <pointsMaterial color="#ffffff" size={0.14} transparent opacity={0.9} depthWrite={false} /></points>
  ) : (
    <lineSegments><bufferGeometry ref={ref}><bufferAttribute attach="attributes-position" args={[pos, 3]} /></bufferGeometry>
      <lineBasicMaterial color="#c9d6ea" transparent opacity={0.45} depthWrite={false} /></lineSegments>
  );
}

/** Occasional lightning: a brief flash of the scene's ambient light. */
function Lightning() {
  const l = useRef<THREE.AmbientLight>(null);
  const next = useRef(3 + Math.random() * 6);
  useFrame((_, dt) => {
    next.current -= dt;
    if (!l.current) return;
    if (next.current < 0) { l.current.intensity = 2.4; next.current = 5 + Math.random() * 10; }
    l.current.intensity = Math.max(0, l.current.intensity - dt * 9);
  });
  return <ambientLight ref={l} intensity={0} color="#dfe6ff" />;
}

/** Smoke rising from a chimney: a few puffs, recycled. */
function Smoke({ at }: { at: [number, number, number] }) {
  const g = useRef<THREE.Group>(null);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#e9e4ea", roughness: 1, transparent: true, opacity: 0.5, depthWrite: false, flatShading: true }), []);
  useFrame((_, dt) => {
    g.current?.children.forEach((c, i) => {
      c.position.y += dt * 0.35; c.position.x += dt * 0.18 * AMBIENT.wind.value;
      const age = c.position.y / 2.2;
      c.scale.setScalar(0.12 + age * 0.35);
      (c as THREE.Mesh).visible = age < 1;
      if (age >= 1) { c.position.set(0, (i % 2) * 0.05, 0); }
    });
  });
  return (
    <group ref={g} position={at}>
      {[0, 1, 2, 3, 4, 5].map((i) => <mesh key={i} material={mat} position={[0, i * 0.37, 0]}><icosahedronGeometry args={[1, 0]} /></mesh>)}
    </group>
  );
}

/** Lanterns along the road and at the gate, lit at night (emissive; one real light at the gate). */
function Lanterns({ spots }: { spots: [number, number, number][] }) {
  const glow = useMemo(() => new THREE.MeshStandardMaterial({ color: "#ffcf7a", emissive: "#ffb04a", emissiveIntensity: 1.6 }), []);
  const pole = useMemo(() => new THREE.MeshStandardMaterial({ color: "#5a4637" }), []);
  useFrame(() => { glow.emissiveIntensity = 1.6 + Math.sin(AMBIENT.time.value * 7) * 0.15 + Math.sin(AMBIENT.time.value * 13) * 0.1; });
  return (
    <group>
      {spots.map(([x, y, z], i) => (
        <group key={i} position={[x, y, z]}>
          <mesh material={pole} position={[0, 0.35, 0]}><cylinderGeometry args={[0.025, 0.03, 0.7, 4]} /></mesh>
          <mesh material={glow} position={[0, 0.74, 0]}><boxGeometry args={[0.13, 0.16, 0.13]} /></mesh>
        </group>
      ))}
      <pointLight position={[spots[0][0], spots[0][1] + 1, spots[0][2]]} color="#ffb860" intensity={6} distance={7} decay={2} />
    </group>
  );
}

/** A few birds gliding in wide circles on fair days. */
function Birds({ count }: { count: number }) {
  const g = useRef<THREE.Group>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#5d5060", side: THREE.DoubleSide }), []);
  useFrame(() => {
    const t = AMBIENT.time.value;
    g.current?.children.forEach((b, i) => {
      const a = t * 0.12 + (i / count) * Math.PI * 2, r = 13 + i * 2.2;
      b.position.set(Math.cos(a) * r - 3, 11 + Math.sin(t * 0.5 + i) * 0.8, Math.sin(a) * r);
      b.rotation.y = -a;
      const flap = Math.sin(t * 6 + i * 2) * 0.5;
      (b.children[0] as THREE.Mesh).rotation.x = flap; (b.children[1] as THREE.Mesh).rotation.x = -flap;
    });
  });
  return (
    <group ref={g}>
      {[...Array(count).keys()].map((i) => (
        <group key={i}>
          <mesh material={mat} position={[0, 0, 0.18]}><planeGeometry args={[0.12, 0.36]} /></mesh>
          <mesh material={mat} position={[0, 0, -0.18]}><planeGeometry args={[0.12, 0.36]} /></mesh>
        </group>
      ))}
    </group>
  );
}

export function Atmosphere({ env, night, level, chimney, lanterns }: {
  env: Env; night: boolean; level: number;                    // level: 1 high, 0.6 balanced, 0.3 performance
  chimney: [number, number, number]; lanterns: [number, number, number][];
}) {
  const fx = env.effects !== "off";
  const wet = env.weather === "rain" || env.weather === "storm";
  const cloudy = env.weather !== "clear" && env.weather !== "fog";
  const n = (k: number) => Math.max(1, Math.round(k * level * (env.effects === "reduced" ? 0.5 : 1)));
  return (
    <>
      <AmbientClock env={env} />
      {night && env.weather !== "fog" && !wet && <><Stars count={n(500)} /><Moon /></>}
      {(cloudy || (env.weather === "clear" && !night)) && <Clouds count={cloudy ? n(9) : n(3)} dark={night} rainy={wet || env.weather === "snow"} />}
      {fx && wet && <Precipitation kind="rain" count={n(env.weather === "storm" ? 1400 : 900)} />}
      {fx && env.weather === "snow" && <Precipitation kind="snow" count={n(900)} />}
      {fx && env.weather === "storm" && <Lightning />}
      {fx && <Smoke at={chimney} />}
      {night && <Lanterns spots={lanterns} />}
      {fx && !night && (env.weather === "clear" || env.weather === "clouds") && <Birds count={n(5)} />}
    </>
  );
}
