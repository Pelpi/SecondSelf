// The four towers of SELF CASTLE: logical views of the one knowledge base.
// The backend assigns every document to a tower (explicit choice > vault section > words > type)
// and returns the reason (`tower_origin`). Nothing is moved or copied because of a tower.
import { BookOpenText, BriefcaseBusiness, Palette, KeyRound, type LucideIcon } from "lucide-react";
import type { TowerKey, TowerOrigin } from "./api";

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

export const towerByKey = (k: string | null | undefined): Tower | undefined => TOWERS.find((t) => t.key === k);

export const ORIGIN_LABEL: Record<TowerOrigin, string> = {
  explicit: "scelta da te",
  section: "dalla sezione dell'archivio",
  keywords: "dalle parole del documento",
  type: "dal tipo di documento",
  default: "nessun indizio: archivio generale",
};
