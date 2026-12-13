// The four towers of SELF CASTLE: logical views of the one knowledge base.
// The backend assigns every document to a tower (explicit choice > vault section > words > type)
// and returns the reason (`tower_origin`). Nothing is moved or copied because of a tower.
import {
  BookOpenText, BriefcaseBusiness, Camera, Code, Compass, EighthNotes, Feather, FlaskConical, Globe, Heart,
  KeyRound, Languages, Leaf, Lightbulb, Palette, Plane, Star, Users, type LucideIcon,
} from "lucide-react";
import type { TowerKey, TowerOrigin } from "./api";
import type { StructureSummary } from "./castle";

/** The icons a building can carry (the names stored in castle.json). */
export const BUILDING_ICONS: Record<string, LucideIcon> = {
  book: BookOpenText, briefcase: BriefcaseBusiness, palette: Palette, key: KeyRound, music: EighthNotes,
  flask: FlaskConical, globe: Globe, camera: Camera, languages: Languages, users: Users, plane: Plane,
  lightbulb: Lightbulb, heart: Heart, code: Code, leaf: Leaf, star: Star, compass: Compass, feather: Feather,
};

export interface Tower {
  key: TowerKey;
  name: string;          // full name
  short: string;         // one word
  holds: string;         // what lives there, in plain words
  hue: string;           // CSS variable for text and marks (contrast-checked)
  paint: [string, string, string]; // scene colours: walls, trim, banner (hex, both themes)
  icon: LucideIcon;
  private: boolean;
  to: string;
  system?: boolean;      // one of the four original towers
  type?: string;         // building type label, for buildings made in the Workshop
}

export const TOWERS: Tower[] = [
  { key: "cultura", name: "Torre della Cultura", short: "Cultura", icon: BookOpenText, private: false,
    holds: "Studio, università, scienza, tecnologia, storia, filosofia, letteratura, libri, articoli, ricerche, corsi.",
    hue: "var(--tower-cultura)", paint: ["#efe6d4", "#d9cdb8", "#6f9cbc"], to: "/tower/cultura" },
  { key: "lavoro", name: "Torre del Lavoro", short: "Lavoro", icon: BriefcaseBusiness, private: false,
    holds: "Lavoro, aziende, clienti, sviluppo software, progetti professionali, preventivi, riunioni, portfolio.",
    hue: "var(--tower-lavoro)", paint: ["#d9b59c", "#b0805f", "#b8693f"], to: "/tower/lavoro" },
  { key: "creativita", name: "Torre della Creatività", short: "Creatività", icon: Palette, private: false,
    holds: "Design, grafica, scrittura, worldbuilding, arte, fotografia, 3D, branding, prompt, esperimenti.",
    hue: "var(--tower-creativita)", paint: ["#e8c9a2", "#c98a4f", "#e0912f"], to: "/tower/creativita" },
  { key: "personale", name: "Torre Personale", short: "Personale", icon: KeyRound, private: true,
    holds: "Diario, riflessioni, esperienze, obiettivi, decisioni, relazioni, abitudini, crescita personale.",
    hue: "var(--tower-personale)", paint: ["#ddd3e6", "#a998c7", "#8a72b8"], to: "/tower/personale" },
];

// The buildings of the living castle (castle.json), registered when the castle is loaded: the
// four towers keep their identity (with the name chosen in the Workshop), the others get theirs
// from their colours and icon.
const BUILDINGS = new Map<string, Tower>();

export function registerBuildings(list: StructureSummary[]) {
  BUILDINGS.clear();
  for (const s of list) {
    const sys = TOWERS.find((t) => t.key === s.slug);
    BUILDINGS.set(s.slug, sys ? { ...sys, name: s.name, system: true } : {
      key: s.slug, name: s.name, short: s.name.split(/\s+/).slice(-1)[0] ?? s.name, holds: s.description || s.type_label,
      hue: s.accent_color, paint: [s.primary_color, s.secondary_color, s.accent_color],
      icon: BUILDING_ICONS[s.icon] ?? Star, private: s.private, to: `/tower/${s.slug}`, system: false, type: s.type_label,
    });
  }
}

export const towerByKey = (k: string | null | undefined): Tower | undefined =>
  (k ? BUILDINGS.get(k) : undefined) ?? TOWERS.find((t) => t.key === k);

/** Every active building known to the interface: the four towers first, then the others. */
export const allBuildings = (): Tower[] => BUILDINGS.size ? [...BUILDINGS.values()] : TOWERS;

export const ORIGIN_LABEL: Record<TowerOrigin, string> = {
  explicit: "scelta da te",
  rule: "dalle regole di un edificio",
  section: "dalla sezione dell'archivio",
  keywords: "dalle parole del documento",
  type: "dal tipo di documento",
  default: "nessun indizio: archivio generale",
};
