// The library's rooms: visual and navigational groupings of the existing document types.
// They are labels only: types, categories and files are unchanged (a type belongs to one room).
import type { DocSummary } from "./api";

export type RoomKey = "workshop" | "ideas" | "reading" | "personal" | "chronicle" | "archive";

export interface Room {
  key: RoomKey;
  name: string;        // the department's name, shown as a title
  plain: string;       // what it is, in plain words (always shown next to the name)
  holds: string;       // one-line description of the contents
  numeral: string;     // collection number, used in classification marks (e.g. "III")
  types: string[];     // document types collected here ([] = everything)
  hue: string;         // CSS variable
  to: string;          // where it opens
}

export const ROOMS: Room[] = [
  { key: "workshop", name: "Il Laboratorio", plain: "Progetti", numeral: "I", holds: "Progetti, obiettivi, esperimenti e prototipi in corso.",
    types: ["project", "goal"], hue: "var(--room-workshop)", to: "/projects" },
  { key: "ideas", name: "La Camera delle Idee", plain: "Idee", numeral: "II", holds: "Idee, ipotesi e opinioni non ancora concluse.",
    types: ["idea", "hypothesis", "opinion"], hue: "var(--room-ideas)", to: "/library?room=ideas" },
  { key: "reading", name: "Le Sale di Lettura", plain: "Conoscenze", numeral: "III", holds: "Conoscenze, ricerche, riferimenti e competenze acquisite.",
    types: ["knowledge", "reference", "skill"], hue: "var(--room-reading)", to: "/library?room=reading" },
  { key: "personal", name: "L'Archivio Personale", plain: "Identità e ricordi", numeral: "IV", holds: "Fatti su di te, convinzioni, preferenze, esperienze e persone.",
    types: ["fact", "belief", "preference", "experience", "person"], hue: "var(--room-personal)", to: "/library?room=personal" },
  { key: "chronicle", name: "Le Cronache", plain: "Eventi e decisioni", numeral: "V", holds: "Eventi, decisioni e la tua storia nel tempo.",
    types: ["event", "decision"], hue: "var(--room-chronicle)", to: "/library?room=chronicle" },
  { key: "archive", name: "Il Grande Archivio", plain: "Tutta la collezione", numeral: "VI", holds: "L'intera collezione, comprese le note non classificate.",
    types: [], hue: "var(--room-archive)", to: "/library" },
];

/** A catalogue mark built only from the document's own metadata: collection, type, year. */
export function shelfMark(d: { type?: string | null; created?: string | null; event_date?: string | null }): string {
  const r = roomOf(d.type);
  const code = (d.type ?? "nota").slice(0, 3).toUpperCase();
  const y = (d.created ?? d.event_date ?? "").slice(0, 4);
  return [r.numeral, code, y].filter(Boolean).join(" · ");
}

export const roomByKey = (k: string | null | undefined) => ROOMS.find((r) => r.key === k) ?? null;

/** The room a type belongs to (notes, system docs and unknown types live in the Archive). */
export function roomOf(type: string | null | undefined): Room {
  return ROOMS.find((r) => r.types.includes(type ?? "")) ?? ROOMS[ROOMS.length - 1];
}

/** Count documents per room from the dashboard's per-type counts. */
export function roomCounts(byType: { type: string | null; n: number }[]): Record<RoomKey, number> {
  const out = Object.fromEntries(ROOMS.map((r) => [r.key, 0])) as Record<RoomKey, number>;
  let all = 0;
  for (const t of byType) {
    if (t.type === "system") continue;
    all += t.n;
    const r = roomOf(t.type);
    if (r.key !== "archive") out[r.key] += t.n;
  }
  out.archive = all;
  return out;
}

export const docRoom = (d: Pick<DocSummary, "type">) => roomOf(d.type);

/** Resolve a CSS colour (including var(--x)) to a concrete value, for canvas / WebGL. */
export function cssColor(value: string, el: Element = document.documentElement): string {
  const m = /^var\((--[^)]+)\)$/.exec(value.trim());
  if (!m) return value;
  return getComputedStyle(el).getPropertyValue(m[1]).trim() || "#888";
}
