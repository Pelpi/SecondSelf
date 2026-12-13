// Callimaco, the castle's librarian (named after the scholar who catalogued the library of
// Alexandria). An original small portrait in SVG: an old scholar with a white beard, round
// spectacles and a cap. The state shown always comes from what the assistant is really doing.
import { cn } from "../lib/utils";

export type CallimacoState =
  | "idle" | "listening" | "thinking" | "searching" | "answering" | "linking" | "uncertain" | "error";

export const STATE_LABEL: Record<CallimacoState, string> = {
  idle: "In attesa",
  listening: "In ascolto",
  thinking: "In elaborazione",
  searching: "Ricerca nell'archivio",
  answering: "Risposta",
  linking: "Scoperta di collegamenti",
  uncertain: "Incertezza",
  error: "Errore",
};

const RING: Record<CallimacoState, string> = {
  idle: "var(--border-strong)", listening: "var(--info)", thinking: "var(--gold)", searching: "var(--gold)",
  answering: "var(--accent)", linking: "var(--tower-personale)", uncertain: "var(--warn)", error: "var(--danger)",
};

export function CallimacoPortrait({ state, size = 56, className }: { state: CallimacoState; size?: number; className?: string }) {
  const busy = state === "thinking" || state === "searching";
  // where the eyes look: down at the scrolls while searching, up while thinking, at you otherwise
  const eye = state === "searching" ? { dx: 0, dy: 1.3 } : state === "thinking" ? { dx: 1, dy: -1.2 } : state === "linking" ? { dx: -1.2, dy: 0 } : { dx: 0, dy: 0 };
  const brow = state === "uncertain" || state === "error" ? 1.6 : state === "listening" ? -0.8 : 0;
  const mouth = state === "answering" ? "M27 44 Q32 47.5 37 44" : state === "uncertain" ? "M27.5 45 Q32 43.5 36.5 45.5" : state === "error" ? "M27.5 46 Q32 43 36.5 46" : "M28 44.5 Q32 46.2 36 44.5";
  return (
    <span className={cn("relative inline-flex shrink-0", className)} style={{ width: size, height: size }} role="img" aria-label={`Callimaco: ${STATE_LABEL[state]}`}>
      <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden>
        <defs>
          <clipPath id="cal-frame"><circle cx="32" cy="32" r="29" /></clipPath>
        </defs>
        <circle cx="32" cy="32" r="31" fill="var(--parchment)" stroke={RING[state]} strokeWidth="2"
          className={cn(busy && "animate-[cal-pulse_1.6s_ease-in-out_infinite]")} />
        <g clipPath="url(#cal-frame)">
          {/* shelves behind him */}
          <rect x="0" y="0" width="64" height="64" fill="var(--elevated)" />
          {[12, 22].map((y) => <rect key={y} x="0" y={y} width="64" height="1.4" fill="var(--c-wood)" opacity="0.5" />)}
          {[4, 8, 11, 15, 46, 50, 53, 57].map((x, i) => <rect key={x} x={x} y={i % 2 ? 4 : 5.5} width="2.6" height={i % 2 ? 8 : 6.5} rx="0.6"
            fill={["var(--tower-cultura)", "var(--tower-lavoro)", "var(--tower-creativita)", "var(--tower-personale)"][i % 4]} opacity="0.55" />)}
          {/* robe */}
          <path d="M8 64 C10 50 20 46 32 46 C44 46 54 50 56 64 Z" fill="var(--c-terracotta)" />
          <path d="M26 47 L32 58 L38 47" fill="none" stroke="var(--c-gold)" strokeWidth="1.4" />
          {/* head */}
          <ellipse cx="32" cy="32" rx="11.5" ry="13" fill="#e9c9a8" />
          <path d="M20.6 30 Q19 33 21 35.5" fill="none" stroke="#d8b08b" strokeWidth="1" />
          <path d="M43.4 30 Q45 33 43 35.5" fill="none" stroke="#d8b08b" strokeWidth="1" />
          {/* cap */}
          <path d="M20 26 C20 15 44 15 44 26 C38 23 26 23 20 26 Z" fill="var(--tower-personale)" />
          <circle cx="32" cy="15.6" r="1.6" fill="var(--c-gold)" />
          {/* brows */}
          <path d={`M24.5 ${27.4 - brow * 0.4} Q27 ${26 + brow * 0.2} 29.5 ${27 + brow * 0.5}`} fill="none" stroke="#f4f1ea" strokeWidth="1.6" strokeLinecap="round" />
          <path d={`M34.5 ${27 + brow * 0.5} Q37 ${26 + brow * 0.2} 39.5 ${27.4 - brow * 0.4}`} fill="none" stroke="#f4f1ea" strokeWidth="1.6" strokeLinecap="round" />
          {/* spectacles and eyes */}
          <circle cx="27" cy="31" r="3.6" fill="#fffaf0" stroke="var(--c-wood)" strokeWidth="1.1" />
          <circle cx="37" cy="31" r="3.6" fill="#fffaf0" stroke="var(--c-wood)" strokeWidth="1.1" />
          <path d="M30.6 31 H33.4" stroke="var(--c-wood)" strokeWidth="1.1" />
          <circle cx={27 + eye.dx} cy={31 + eye.dy} r="1.25" fill="#3a332b" className="transition-all duration-500" />
          <circle cx={37 + eye.dx} cy={31 + eye.dy} r="1.25" fill="#3a332b" className="transition-all duration-500" />
          {/* nose, moustache and beard */}
          <path d="M32 32.5 Q33.6 36.5 31.4 37.4" fill="none" stroke="#c99c76" strokeWidth="1.1" strokeLinecap="round" />
          <path d="M21.5 38 C22 52 29 57 32 57 C35 57 42 52 42.5 38 C39 41.5 35.5 42 32 42 C28.5 42 25 41.5 21.5 38 Z" fill="#f4f1ea" />
          <path d="M26 41 Q32 38.4 38 41" fill="none" stroke="#e3dfd4" strokeWidth="2.2" strokeLinecap="round" />
          <path d={mouth} fill="none" stroke="#9c8f7f" strokeWidth="1.2" strokeLinecap="round" />
          {/* a scroll in hand while searching or linking */}
          {(state === "searching" || state === "linking") && (
            <g><rect x="40" y="50" width="14" height="5" rx="2.5" fill="var(--parchment)" stroke="var(--c-wood)" strokeWidth="0.8" />
              {state === "linking" && <path d="M44 52.5 H50" stroke="var(--tower-personale)" strokeWidth="1" strokeDasharray="1.5 1" />}</g>
          )}
        </g>
      </svg>
      {(state === "uncertain" || state === "error") && (
        <span className="absolute -right-0.5 -top-0.5 flex size-[34%] items-center justify-center rounded-full border border-surface text-[60%] font-bold leading-none text-bg"
          style={{ background: RING[state] }} aria-hidden>{state === "error" ? "!" : "?"}</span>
      )}
    </span>
  );
}

/** How much to trust each source: the four labels Callimaco uses, always shown with the answer. */
export const TRUST = [
  { key: "confirmed", label: "Confermato", help: "Registrato o confermato da te.", tone: "var(--ok)" },
  { key: "extracted", label: "Estratto", help: "Estratto da un file o da una conversazione importata.", tone: "var(--info)" },
  { key: "inferred", label: "Interpretazione AI", help: "Dedotto da un modello: da verificare prima di considerarlo un fatto.", tone: "var(--tower-personale)" },
  { key: "hypothesis", label: "Ipotesi", help: "Ipotesi, idea non verificata o informazione da verificare.", tone: "var(--warn)" },
] as const;

export interface Trust { key: string; label: string; help: string; tone: string }
/** Maps the document's recorded confidence to one of the four labels. Nothing missing is upgraded:
 *  a document with no recorded confidence says so instead of being shown as confirmed. */
export function trustOf(s: { confidence?: string | null; type?: string | null }): Trust {
  if (s.type === "hypothesis" || s.confidence === "unverified") return TRUST[3];
  if (s.confidence === "inferred") return TRUST[2];
  if (s.confidence === "extracted") return TRUST[1];
  if (s.confidence === "confirmed") return TRUST[0];
  if (s.confidence === "outdated") return { key: "outdated", label: "Superato", help: "Era vero in passato, non è più attuale.", tone: "var(--subtle)" };
  return { key: "unknown", label: "Affidabilità non indicata", help: "Il documento non dichiara quanto è affidabile.", tone: "var(--subtle)" };
}
