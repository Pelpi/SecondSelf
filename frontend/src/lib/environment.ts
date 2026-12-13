// The castle's environment: time of day, season and weather. Everything is computed on this
// machine — no weather service, no location: "auto" weather is a local, day-stable random draw.
import { useEffect, useState } from "react";

export type Phase = "morning" | "day" | "sunset" | "night";
export type Season = "spring" | "summer" | "autumn" | "winter";
export type Weather = "clear" | "clouds" | "rain" | "storm" | "fog" | "snow";
export type Quality = "auto" | "high" | "balanced" | "performance";

export interface EnvSettings {
  phase: "auto" | Phase;        // auto follows the local clock
  season: "auto" | Season;      // auto follows the month (northern hemisphere)
  weather: "auto" | Weather;    // auto: random but stable for the whole day
  effects: "full" | "reduced" | "off";   // ambient animation (water, wind, particles, residents walking)
  quality: Quality;
  view: "3d" | "2d";            // 2D: the illustrated castle, no WebGL work at all
}
export interface Env { phase: Phase; season: Season; weather: Weather; effects: EnvSettings["effects"]; quality: Quality }

const KEY = "ss-env";
export const DEFAULT_ENV: EnvSettings = { phase: "auto", season: "auto", weather: "auto", effects: "full", quality: "auto", view: "3d" };

export const PHASE_LABEL: Record<Phase, string> = { morning: "Mattino", day: "Giorno", sunset: "Tramonto", night: "Notte" };
export const SEASON_LABEL: Record<Season, string> = { spring: "Primavera", summer: "Estate", autumn: "Autunno", winter: "Inverno" };
export const WEATHER_LABEL: Record<Weather, string> = { clear: "Sereno", clouds: "Nuvoloso", rain: "Pioggia", storm: "Temporale", fog: "Nebbia", snow: "Neve" };
export const EFFECTS_LABEL: Record<EnvSettings["effects"], string> = { full: "Complete", reduced: "Ridotte", off: "Nessuna" };
export const QUALITY_LABEL: Record<Quality, string> = { auto: "Automatica", high: "Alta", balanced: "Bilanciata", performance: "Prestazioni" };

export function loadEnv(): EnvSettings {
  try { return { ...DEFAULT_ENV, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { ...DEFAULT_ENV }; }
}
export function saveEnv(s: EnvSettings) {
  localStorage.setItem(KEY, JSON.stringify(s));
  window.dispatchEvent(new Event("ss:env"));
}

export function phaseAt(d: Date): Phase {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h >= 5.5 && h < 9) return "morning";
  if (h >= 9 && h < 17.5) return "day";
  if (h >= 17.5 && h < 20.5) return "sunset";
  return "night";
}
export function seasonAt(d: Date): Season {
  const m = d.getMonth();
  return m <= 1 || m === 11 ? "winter" : m <= 4 ? "spring" : m <= 7 ? "summer" : "autumn";
}
/** Day-stable pseudo-random weather, weighted by season. Pure function of the date. */
export function weatherAt(d: Date, season: Season): Weather {
  const seed = d.getFullYear() * 1000 + Math.floor((d.getTime() - new Date(d.getFullYear(), 0, 0).getTime()) / 86400000);
  const r = (Math.sin(seed * 12.9898) * 43758.5453) % 1;
  const x = Math.abs(r);
  const table: Record<Season, [Weather, number][]> = {
    spring: [["clear", 0.45], ["clouds", 0.3], ["rain", 0.17], ["storm", 0.04], ["fog", 0.04]],
    summer: [["clear", 0.62], ["clouds", 0.2], ["storm", 0.1], ["rain", 0.08]],
    autumn: [["clouds", 0.34], ["clear", 0.28], ["rain", 0.2], ["fog", 0.14], ["storm", 0.04]],
    winter: [["clear", 0.3], ["clouds", 0.3], ["snow", 0.22], ["fog", 0.12], ["rain", 0.06]],
  };
  let acc = 0;
  for (const [w, p] of table[season]) { acc += p; if (x < acc) return w; }
  return "clear";
}

export function resolveEnv(s: EnvSettings, now = new Date()): Env {
  const season = s.season === "auto" ? seasonAt(now) : s.season;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  return {
    phase: s.phase === "auto" ? phaseAt(now) : s.phase,
    season,
    weather: s.weather === "auto" ? weatherAt(now, season) : s.weather,
    effects: reduced && s.effects === "full" ? "reduced" : s.effects,
    quality: s.quality,
  };
}

/** Settings plus the resolved environment; re-resolves every minute so "auto" follows the clock. */
export function useEnvironment(): [EnvSettings, Env, (patch: Partial<EnvSettings>) => void] {
  const [settings, setSettings] = useState(loadEnv);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const onEnv = () => setSettings(loadEnv());
    window.addEventListener("ss:env", onEnv);
    const iv = setInterval(() => setTick((t) => t + 1), 60000);
    return () => { window.removeEventListener("ss:env", onEnv); clearInterval(iv); };
  }, []);
  const env = resolveEnv(settings);
  void tick;
  return [settings, env, (patch) => saveEnv({ ...settings, ...patch })];
}
