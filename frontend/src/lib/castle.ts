// THE LIVING CASTLE on the client: the buildings registry (castle.json in the vault, served by
// /api/castle), their floors, rooms and shelves, and the calls of the Architect's Workshop.
// Everything here is a view of the same knowledge base: rooms and shelves are computed from the
// documents' category, tags and type; moving or archiving a building never moves or deletes a file.
import { useCallback, useEffect, useReducer } from "react";
import { ApiError } from "./api";
import { ApprovalNeeded } from "./ai";
import { registerBuildings } from "./towers";
export { BUILDING_ICONS } from "./towers";
import { dataChanged, useDataChanged } from "./useApi";

export type BuildingType = "tower" | "house" | "pavilion" | "library" | "lab" | "custom";
export type ObjectKind = "book" | "volume" | "scroll" | "painting" | "ledger" | "screen" | "audio";
export type RoomKind = "library" | "reading" | "study" | "archive" | "office" | "meeting" | "lab" | "atelier"
  | "gallery" | "writing" | "reflection" | "hall";

export interface Rules { categories: string[]; tags: string[]; types: string[]; keywords: string[] }
export interface RoomDef {
  id: string; name: string; floor: number; kind: RoomKind; description: string; rules: Rules; fallback: boolean;
  shelves: { id: string; name: string; rules: Rules }[];
}
export interface Structure {
  id: string; slug: string; name: string; description: string; building_type: BuildingType; type_label: string;
  primary_color: string; secondary_color: string; accent_color: string; icon: string;
  architecture_style: "round" | "square" | "octagonal" | "slender"; size: "small" | "medium" | "large";
  is_system: boolean; private: boolean; ai_assign: boolean; order: number;
  position: { x: number; z: number }; archive_status: "active" | "archived";
  rules: Rules; rooms: RoomDef[]; relations: string[]; content_types: ObjectKind[];
  created_at: string | null; updated_at: string | null; floors: number;
}
export interface StructureSummary extends Structure { count: number; last: string | null }
export interface CastleSummary {
  structures: StructureSummary[]; types: Record<BuildingType, string>; room_kinds: Record<RoomKind, string>;
  icons: string[]; styles: string[]; sizes: string[]; unplaced: number;
}
export interface ShelfInfo { id: string; name: string; origin: string; count: number; groups?: string[] | null }
export interface LayoutRoom extends Omit<RoomDef, "shelves"> { count: number; unsorted: number; shelves: (ShelfInfo & { rules?: Rules })[] }
export interface StructureLayout extends Omit<Structure, "floors"> {
  count: number; floors: { floor: number; name: string; rooms: LayoutRoom[] }[];
}
export interface ShelfItem {
  id: string; title: string; type: string | null; category: string | null; tags: string[]; excerpt: string;
  created: string | null; updated: string | null; event_date: string | null; favorite: number;
  confidence: string | null; object: ObjectKind; path: string; room_origin: "explicit" | "rules" | "fallback";
}
export interface RoomShelf extends ShelfInfo { offset: number; items: ShelfItem[] }
export interface RoomData {
  structure: Pick<Structure, "slug" | "name" | "building_type" | "primary_color" | "secondary_color" | "accent_color" | "icon" | "private" | "is_system">;
  room: Pick<RoomDef, "id" | "name" | "floor" | "kind" | "description" | "fallback">;
  floor_name: string; count: number; shelves: RoomShelf[];
  neighbours: { id: string; name: string; floor: number }[];
}
export interface Place {
  kind: "structure" | "room" | "shelf"; structure: string; room?: string; shelf?: string; name: string;
  count?: number; path: string[];
}
export interface Location {
  structure: string; structure_name: string; room: string | null; room_name: string | null; floor: number | null;
  floor_name?: string; shelf: string | null; shelf_name: string | null;
}
export interface Suggestion {
  kind: "split" | "new_room" | "merge" | "new_structure"; structure?: string; room?: string; other?: string;
  title: string; detail: string; proposal?: { name?: string; categories?: string[]; rooms?: { name: string; keywords: string[] }[] };
}
export interface StructureInput {
  name?: string; description?: string; building_type?: BuildingType; primary_color?: string; secondary_color?: string;
  accent_color?: string; icon?: string; architecture_style?: string; size?: string; private?: boolean; ai_assign?: boolean;
  rules?: Partial<Rules>; rooms?: Partial<RoomDef>[]; floors?: number; rooms_per_floor?: number; room_names?: string[];
  position?: { x: number; z: number };
}
export interface RoomProposal {
  rooms: { name: string; floor: number; kind: RoomKind; description: string; fallback: boolean; rules: Partial<Rules> }[];
  categories: string[]; tags: string[]; reason: string; provider: string; model: string; external: boolean; origin: "ai";
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method, headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (res.status === 428) throw new ApprovalNeeded(data?.detail?.preview);
  if (!res.ok) {
    const d = data?.detail;
    const msg = typeof d === "string" ? d : d?.message ?? (Array.isArray(d) ? d.map((x: any) => x.msg).join("; ") : `Errore ${res.status}`);
    throw new ApiError(res.status, msg, data);
  }
  return data as T;
}
const enc = encodeURIComponent;
const q = (p: Record<string, string | number | undefined | null>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
  const out = s.toString();
  return out ? `?${out}` : "";
};

export const castleApi = {
  summary: () => req<CastleSummary>("GET", "/api/castle"),
  layout: (slug: string) => req<StructureLayout>("GET", `/api/castle/structures/${enc(slug)}`),
  room: (slug: string, room: string, p: { shelf?: string; offset?: number; per_shelf?: number } = {}) =>
    req<RoomData>("GET", `/api/castle/structures/${enc(slug)}/rooms/${enc(room)}${q(p)}`),
  find: (text: string) => req<Place[]>("GET", `/api/castle/find${q({ q: text })}`),
  locate: (id: string) => req<Location | null>("GET", `/api/castle/locate/${enc(id)}`),
  suggestions: () => req<Suggestion[]>("GET", "/api/castle/suggestions"),
  create: (p: StructureInput) => req<Structure>("POST", "/api/castle/structures", p),
  update: (slug: string, p: StructureInput) => req<Structure>("PUT", `/api/castle/structures/${enc(slug)}`, p),
  archive: (slug: string) => req<Structure>("POST", `/api/castle/structures/${enc(slug)}/archive`),
  restore: (slug: string) => req<Structure>("POST", `/api/castle/structures/${enc(slug)}/restore`),
  remove: (slug: string) => req<unknown>("DELETE", `/api/castle/structures/${enc(slug)}`),
  move: (slug: string, p: { x?: number; z?: number; auto?: boolean }) =>
    req<Structure>("POST", `/api/castle/structures/${enc(slug)}/move`, p),
  organize: (name: string, description: string, building_type: string, approved = false) =>
    req<RoomProposal>("POST", "/api/ai/ops/castle/organize", { name, description, building_type, approved }),
};

/** Where a place of the castle opens in the interface. */
export function placeUrl(p: { structure: string; room?: string | null; shelf?: string | null; doc?: string | null }) {
  return `/castle/${enc(p.structure)}${q({ room: p.room, shelf: p.shelf, doc: p.doc })}`;
}

export const OBJECT_LABEL: Record<ObjectKind, string> = {
  book: "libro", volume: "volume", scroll: "pergamena", painting: "quadro", ledger: "registro", screen: "schermo", audio: "registrazione",
};

export const SHELF_ORIGIN: Record<string, string> = {
  explicit: "scelto a mano", rules: "dalle regole della stanza", category: "dalla categoria", tag: "dall'etichetta",
  none: "senza categoria", aggregate: "gruppi piccoli riuniti",
};

// -- a small shared cache: the castle is loaded once and refreshed after every change ------------
let cache: CastleSummary | null = null;
let pending: Promise<CastleSummary> | null = null;
const subs = new Set<() => void>();

export function loadCastle(): Promise<CastleSummary> {
  if (!pending) {
    pending = castleApi.summary().then((c) => {
      cache = c;
      registerBuildings(c.structures);
      subs.forEach((f) => f());
      return c;
    }).finally(() => { pending = null; });
  }
  return pending;
}

/** The castle's buildings, kept fresh across the app (reloads when any data changes). */
export function useCastle(): CastleSummary | null {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    subs.add(force);
    if (!cache) loadCastle().catch(() => {});
    return () => { subs.delete(force); };
  }, []);
  useDataChanged(useCallback(() => { loadCastle().catch(() => {}); }, []));
  return cache;
}

/** After a structural change: refresh the registry and every view of the archive. */
export function castleChanged() {
  dataChanged();                      // listeners reload; the request below is shared with theirs
  return loadCastle().catch(() => null);
}

export const activeStructures = (c: CastleSummary | null) => (c?.structures ?? []).filter((s) => s.archive_status === "active");
