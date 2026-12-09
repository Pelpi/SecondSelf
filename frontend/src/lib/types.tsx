// Visual identity of each knowledge type: one icon and one hue, used everywhere
// (lists, cards, graph, palette) so a type is recognizable at a glance.
import {
  Book, BookMarked, Brain, CalendarDays, CheckSquare, Compass, FileText, FlaskConical, FolderKanban, Gavel,
  Heart, Lightbulb, MessageSquareQuote, Quote, Settings2, Sparkles, UserRound, Wrench, type LucideIcon,
} from "lucide-react";
import { cn } from "./utils";

export const TYPE_STYLE: Record<string, { icon: LucideIcon; hue: string }> = {
  fact: { icon: CheckSquare, hue: "#3b82f6" },
  opinion: { icon: MessageSquareQuote, hue: "#ec4899" },
  belief: { icon: Compass, hue: "#a855f7" },
  preference: { icon: Heart, hue: "#f43f5e" },
  goal: { icon: Sparkles, hue: "#f59e0b" },
  project: { icon: FolderKanban, hue: "#10b981" },
  idea: { icon: Lightbulb, hue: "#eab308" },
  experience: { icon: BookMarked, hue: "#14b8a6" },
  skill: { icon: Wrench, hue: "#06b6d4" },
  decision: { icon: Gavel, hue: "#f97316" },
  person: { icon: UserRound, hue: "#8b5cf6" },
  event: { icon: CalendarDays, hue: "#0ea5e9" },
  hypothesis: { icon: FlaskConical, hue: "#d946ef" },
  reference: { icon: Quote, hue: "#64748b" },
  knowledge: { icon: Book, hue: "#6366f1" },
  note: { icon: FileText, hue: "#78716c" },
  system: { icon: Settings2, hue: "#71717a" },
};
const FALLBACK = { icon: Brain, hue: "#71717a" };

export const typeStyle = (type: string | null | undefined) => TYPE_STYLE[type ?? ""] ?? FALLBACK;

/** Small square tile with the type icon in its hue. */
export function TypeIcon({ type, size = "md", className }: { type: string | null | undefined; size?: "sm" | "md" | "lg"; className?: string }) {
  const { icon: Icon, hue } = typeStyle(type);
  const box = size === "sm" ? "size-5" : size === "lg" ? "size-9" : "size-7";
  const ico = size === "sm" ? "size-3" : size === "lg" ? "size-4.5" : "size-3.5";
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center rounded-md", box, className)}
      style={{ color: hue, background: `color-mix(in srgb, ${hue} 13%, transparent)` }}>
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
