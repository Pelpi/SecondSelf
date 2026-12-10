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
  if (s < 86400) return `${Math.round(s / 3600)} h fa`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} g fa`;
  return new Date(ts * 1000).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });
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

/** History stamps look like 20261209T101530: render them as a local date-time. */
export function formatStamp(s: string | null | undefined): string {
  if (s && s[4] === "-") { // ISO 8601 (timestamps of the intelligence layer)
    const d = new Date(s);
    if (!isNaN(d.getTime())) return d.toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "");
  }
  if (!s || s.length < 13) return s ?? "—";
  return `${s.slice(6, 8)}/${s.slice(4, 6)}/${s.slice(0, 4)} ${s.slice(9, 11)}:${s.slice(11, 13)}`;
}

export function stampAgo(s: string): string {
  const d = new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15) || "00"}`);
  if (isNaN(d.getTime())) return s;
  return relativeTime(d.getTime() / 1000);
}

export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function daysUntil(d: string | null | undefined): number | null {
  if (!d) return null;
  const t = new Date(`${d.slice(0, 10)}T00:00:00`).getTime();
  if (isNaN(t)) return null;
  return Math.round((t - new Date(`${todayISO()}T00:00:00`).getTime()) / 86400000);
}
