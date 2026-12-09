// The library's rooms: visual and navigational groupings of the existing document types.
// They are labels only: types, categories and files are unchanged (a type belongs to one room).
import type { DocSummary } from "./api";

export type RoomKey = "workshop" | "ideas" | "reading" | "personal" | "chronicle" | "archive";

export interface Room {
  key: RoomKey;
  name: string;        // shown as the room's title
  plain: string;       // what it is, in plain words (always shown next to the name)
  holds: string;       // one-line description of the contents
  types: string[];     // document types collected here ([] = everything)
  hue: string;         // CSS variable
  to: string;          // where it opens
}

export const ROOMS: Room[] = [
  { key: "workshop", name: "Il Laboratorio", plain: "Progetti", holds: "Progetti, obiettivi e lavori in corso.",
    types: ["project", "goal"], hue: "var(--room-workshop)", to: "/projects" },
  { key: "ideas", name: "La Sala delle Idee", plain: "Idee", holds: "Idee, ipotesi e opinioni non ancora concluse.",
    types: ["idea", "hypothesis", "opinion"], hue: "var(--room-ideas)", to: "/library?room=ideas" },
  { key: "reading", name: "La Sala di Lettura", plain: "Conoscenze", holds: "Conoscenze, riferimenti, fonti e competenze acquisite.",
    types: ["knowledge", "reference", "skill"], hue: "var(--room-reading)", to: "/library?room=reading" },
  { key: "personal", name: "La Collezione Personale", plain: "Identità", holds: "Fatti su di te, convinzioni, preferenze, esperienze e persone.",
    types: ["fact", "belief", "preference", "experience", "person"], hue: "var(--room-personal)", to: "/library?room=personal" },
  { key: "chronicle", name: "La Cronaca", plain: "Eventi e decisioni", holds: "Eventi, decisioni e la tua storia nel tempo.",
    types: ["event", "decision"], hue: "var(--room-chronicle)", to: "/library?room=chronicle" },
  { key: "archive", name: "L'Archivio", plain: "Tutto", holds: "L'intera collezione, comprese note non classificate.",
    types: [], hue: "var(--room-archive)", to: "/library" },
];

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
