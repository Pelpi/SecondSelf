// A small panel on the castle: time of day, season, weather, ambient animation, quality and 2D view.
import { useEffect, useRef, useState } from "react";
import { CloudSun } from "lucide-react";
import {
  EFFECTS_LABEL, PHASE_LABEL, QUALITY_LABEL, SEASON_LABEL, WEATHER_LABEL, useEnvironment, type EnvSettings,
} from "../lib/environment";
import { Segmented, Select } from "./ui";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="grid grid-cols-[6.5rem_1fr] items-center gap-2 text-[12.5px]"><span className="text-muted">{label}</span>{children}</label>;
}

export function EnvControl({ webgl }: { webgl: boolean }) {
  const [s, env, set] = useEnvironment();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("mousedown", close); window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("keydown", esc); };
  }, [open]);
  const auto = (v: string, label: string) => (v === "auto" ? `Automatico (${label})` : label);
  return (
    <div ref={box} className="pointer-events-auto relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Ora del giorno, stagione e meteo del castello"
        className="flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface/80 px-3 text-[12px] text-muted shadow-sm backdrop-blur transition-colors hover:text-fg cursor-pointer">
        <CloudSun className="size-3.5" />
        {PHASE_LABEL[env.phase]} · {SEASON_LABEL[env.season]} · {WEATHER_LABEL[env.weather]}
      </button>
      {open && (
        <div className="absolute right-0 top-10 z-30 w-[20rem] space-y-2.5 rounded-[10px] border border-line bg-surface p-4 shadow-lg" role="dialog" aria-label="Ambiente del castello">
          <p className="text-[12px] text-subtle">Calcolato su questo computer: l'ora segue l'orologio, il meteo automatico è casuale ma resta uguale per tutto il giorno.</p>
          <Field label="Ora del giorno">
            <Select value={s.phase} onChange={(e) => set({ phase: e.target.value as EnvSettings["phase"] })}>
              <option value="auto">{auto("auto", PHASE_LABEL[env.phase])}</option>
              {Object.entries(PHASE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Stagione">
            <Select value={s.season} onChange={(e) => set({ season: e.target.value as EnvSettings["season"] })}>
              <option value="auto">{auto("auto", SEASON_LABEL[env.season])}</option>
              {Object.entries(SEASON_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Meteo">
            <Select value={s.weather} onChange={(e) => set({ weather: e.target.value as EnvSettings["weather"] })}>
              <option value="auto">{auto("auto", WEATHER_LABEL[env.weather])}</option>
              {Object.entries(WEATHER_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Animazioni">
            <Segmented value={s.effects} onChange={(v) => set({ effects: v })}
              options={(Object.keys(EFFECTS_LABEL) as EnvSettings["effects"][]).map((k) => ({ value: k, label: EFFECTS_LABEL[k] }))} />
          </Field>
          {webgl && (
            <>
              <Field label="Qualità">
                <Select value={s.quality} onChange={(e) => set({ quality: e.target.value as EnvSettings["quality"] })}>
                  {Object.entries(QUALITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </Field>
              <Field label="Vista">
                <Segmented value={s.view} onChange={(v) => set({ view: v })} options={[{ value: "3d", label: "3D" }, { value: "2d", label: "2D" }]} />
              </Field>
            </>
          )}
          {(s.phase !== "auto" || s.season !== "auto" || s.weather !== "auto") && (
            <button className="text-[12px] text-accent hover:underline cursor-pointer" onClick={() => set({ phase: "auto", season: "auto", weather: "auto" })}>
              Torna tutto automatico
            </button>
          )}
        </div>
      )}
    </div>
  );
}
