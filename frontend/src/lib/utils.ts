import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export function formatDate(d: string | null | undefined): string {
  if (!d) return "—";
  const date = new Date(d.length === 10 ? `${d}T00:00:00` : d);
  if (isNaN(date.getTime())) return d;
  return date.toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });
}

export function relativeTime(ts: number | null): string {
  if (!ts) return "mai";
  const s = Math.round(Date.now() / 1000 - ts);
  if (s < 5) return "adesso";
  if (s < 60) return `${s} s fa`;
  if (s < 3600) return `${Math.round(s / 60)} min fa`;
  return `${Math.round(s / 3600)} h fa`;
}

/** Snippets arrive with \u0002 / \u0003 as highlight delimiters (never HTML). */
export function splitHighlights(s: string): { text: string; hit: boolean }[] {
  const out: { text: string; hit: boolean }[] = [];
  let hit = false;
  for (const part of s.split(/([\u0002\u0003])/)) {
    if (part === "\u0002") hit = true;
    else if (part === "\u0003") hit = false;
    else if (part) out.push({ text: part, hit });
  }
  return out;
}
