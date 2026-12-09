// Visual identity of each knowledge type: one icon, and the hue of the library room it belongs to
// (see rooms.ts), used everywhere (lists, covers, graph, palette).
import {
  Book, BookMarked, Brain, CalendarDays, CheckSquare, Compass, FileText, FlaskConical, FolderKanban, Gavel,
  Heart, Lightbulb, MessageSquareQuote, Quote, Settings2, Sparkles, UserRound, Wrench, type LucideIcon,
} from "lucide-react";
import { cn } from "./utils";

export const TYPE_STYLE: Record<string, { icon: LucideIcon; hue: string }> = {
  fact: { icon: CheckSquare, hue: "var(--room-personal)" },
  opinion: { icon: MessageSquareQuote, hue: "var(--room-ideas)" },
  belief: { icon: Compass, hue: "var(--room-personal)" },
  preference: { icon: Heart, hue: "var(--room-personal)" },
  goal: { icon: Sparkles, hue: "var(--room-workshop)" },
  project: { icon: FolderKanban, hue: "var(--room-workshop)" },
  idea: { icon: Lightbulb, hue: "var(--room-ideas)" },
  experience: { icon: BookMarked, hue: "var(--room-personal)" },
  skill: { icon: Wrench, hue: "var(--room-reading)" },
  decision: { icon: Gavel, hue: "var(--room-chronicle)" },
  person: { icon: UserRound, hue: "var(--room-personal)" },
  event: { icon: CalendarDays, hue: "var(--room-chronicle)" },
  hypothesis: { icon: FlaskConical, hue: "var(--room-ideas)" },
  reference: { icon: Quote, hue: "var(--room-reading)" },
  knowledge: { icon: Book, hue: "var(--room-reading)" },
  note: { icon: FileText, hue: "var(--room-archive)" },
  system: { icon: Settings2, hue: "var(--room-archive)" },
};
const FALLBACK = { icon: Brain, hue: "var(--room-archive)" };

export const typeStyle = (type: string | null | undefined) => TYPE_STYLE[type ?? ""] ?? FALLBACK;

/** Small square tile with the type icon in its hue. */
export function TypeIcon({ type, size = "md", className }: { type: string | null | undefined; size?: "sm" | "md" | "lg"; className?: string }) {
  const { icon: Icon, hue } = typeStyle(type);
  const box = size === "sm" ? "size-5" : size === "lg" ? "size-9" : "size-7";
  const ico = size === "sm" ? "size-3" : size === "lg" ? "size-4.5" : "size-3.5";
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center rounded-[5px]", box, className)}
      style={{ color: hue, background: `color-mix(in srgb, ${hue} 15%, transparent)` }}>
      <Icon className={ico} strokeWidth={2} />
    </span>
  );
}

/** Default folder for a new document of each type (mirrors the backend defaults; notes created
 *  deliberately go to the knowledge base, quick captures go to the Inbox). */
export const TYPE_SECTION: Record<string, string> = {
  fact: "01_IDENTITY", opinion: "02_MIND", belief: "02_MIND", preference: "09_PREFERENCES", goal: "08_GOALS",
  project: "04_PROJECTS", idea: "02_MIND", experience: "07_PERSONAL", skill: "03_KNOWLEDGE",
  decision: "10_DECISIONS", person: "13_RELATIONSHIPS", event: "11_TIMELINE", hypothesis: "02_MIND",
  reference: "03_KNOWLEDGE", knowledge: "03_KNOWLEDGE", note: "03_KNOWLEDGE", system: "00_SYSTEM",
};
