// Typed client for the local SELF CASTLE backend.

export type Confidence = "confirmed" | "extracted" | "inferred" | "unverified" | "outdated";

export interface DocSummary {
  path: string; id: string; has_id: number; title: string; type: string | null;
  category: string | null; status: string | null; confidence: Confidence | null; source: string | null;
  created: string | null; updated: string | null; event_date: string | null;
  identity_aspect: string | null; priority: string | null; start_date: string | null; target_date: string | null;
  favorite: number; archived: number; inbox_status: string | null;
  tasks_total: number | null; tasks_done: number | null; progress: number | null;
  section: string; tags: string[]; excerpt: string; word_count: number; mtime_ns: number;
  parse_error: string | null;
  tower: TowerKey | null; tower_origin: TowerOrigin | null;
}

/** A building of the castle: one of the four original towers or the slug of a building made in the Workshop. */
export type TowerKey = string;
export type SystemTowerKey = "cultura" | "lavoro" | "creativita" | "personale";
export type TowerOrigin = "explicit" | "rule" | "section" | "keywords" | "type" | "default";
export interface TowerInfo { key: TowerKey; label: string; short: string; description: string; private: boolean }
export interface TowerCount extends TowerInfo { n: number; last: string | null }
export interface TowerPage extends TowerInfo {
  total: number; recent: DocSummary[]; favorites: DocSummary[]; projects: DocSummary[];
  facets: LibraryPage["facets"]; origins: { key: TowerOrigin; n: number }[];
}
export interface TowerSuggestion { tower: TowerKey; origin: string; reason: string }

export interface Link { target: string; rel: string; origin: string; doc: DocSummary | null }
export interface Backlink { path: string; id: string; title: string; type: string | null; section: string; archived: number; rel: string }
export interface HistoryEntry {
  doc_id: string; title: string; saved_at: string; device: string; action: string; path: string | null;
  reason: string; previous_hash: string | null; new_hash: string | null; snapshot: string | null;
}
export interface Task { line: number; done: boolean; text: string; section: string; milestone: boolean }

export interface Doc extends DocSummary {
  body: string; hash: string; frontmatter: Record<string, unknown>;
  outgoing: Link[]; backlinks: Backlink[]; history: HistoryEntry[]; tasks: Task[];
}

export interface SearchHit extends DocSummary {
  snippet: string; score: number; related_count: number; match: "text" | "related"; via?: string;
}

export interface Status {
  version: string; vault_dir: string; state_dir: string; index_db: string; device_name: string;
  ai_mode: string; documents: number; scan_interval: number;
  index: { state: string; last_scan_at: number | null; last_scan_ms: number | null; last_changes: number };
  conflicts: { path: string; mtime: number }[];
  errors: { path: string; error: string }[];
  duplicate_ids: { id: string; paths: string }[];
}

export interface Section { key: string; label: string; purpose: string; default_type: string }
export interface Meta {
  sections: Section[]; types: string[]; confidences: Confidence[]; project_statuses: string[];
  generic_statuses: string[]; inbox_statuses: string[]; priorities: string[]; relation_types: string[];
  capture_kinds: string[]; identity_aspects: string[];
}

export interface Facet { key: string | null; n: number }
export interface LibraryPage {
  items: DocSummary[]; total: number; offset: number;
  facets: { types: Facet[]; categories: Facet[]; tags: Facet[]; confidences: Facet[]; towers?: Facet[] };
  counts: { all: number; favorites: number; archived: number };
}

export interface Activity {
  key: string; doc_id: string; at: string; device: string; action: string; reason: string | null; title: string | null;
  doc: { id: string; title: string; type: string | null; archived: number } | null;
}

export interface Dashboard {
  metrics: Record<string, number>;
  by_type: { type: string | null; n: number }[];
  continue: (DocSummary & { opened_at: number })[];
  favorites: DocSummary[]; active_projects: DocSummary[]; projects_to_review: DocSummary[];
  recent_modified: DocSummary[]; recent_created: DocSummary[]; inbox: DocSummary[];
  activity: Activity[]; is_empty: boolean; towers: TowerCount[];
  recent_imports: DocSummary[]; pending_imports: number;
}

export interface GraphData {
  nodes: { id: string; title: string; type: string | null; section: string; status: string | null; archived: number; favorite: number; category: string | null; tower: TowerKey | null }[];
  edges: { source: string; target: string; rel: string }[];
}

export interface ImportPreview {
  ok: boolean; error?: string; token: string; filename: string; kind: string; size: number; hash: string;
  title: string; warnings: string[]; suggested_type: string; suggested_section: string;
  preview: string; chars: number; keep_attachment_default: boolean; keep_attachment_required?: boolean;
  duplicate_of: { id: string; title: string } | null;
  origin_path?: string | null; info?: Record<string, unknown>; suggested_tower?: TowerSuggestion; staged_at?: number;
}
export interface ImportClassification {
  tower: TowerKey | null; type: string | null; category: string | null; tags: string[]; reason: string;
  provider: string; model: string; external: boolean;
}
export interface ImportItem {
  token: string; title: string; type: string; section: string; category?: string | null; tags: string[];
  confidence: Confidence; keep_attachment: boolean; allow_duplicate: boolean; tower?: TowerKey | null;
}
export interface ImportResult { status: "imported" | "duplicate" | "error"; doc?: { id: string; title: string; path?: string }; error?: string; token?: string }

export interface OnboardingCandidate {
  key: string; title: string; type: string; folder: string; group: "known" | "topic";
  description: string; preview: string; exists: boolean;
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public body: any) { super(message); }
}

export async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(url, {
    method,
    headers: body !== undefined && !isForm ? { "Content-Type": "application/json" } : undefined,
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = typeof data?.detail === "string" ? data.detail
      : Array.isArray(data?.detail) ? data.detail.map((d: any) => d.msg).join("; ") : `Errore ${res.status}`;
    throw new ApiError(res.status, detail, data);
  }
  return data as T;
}

type Params = Record<string, string | number | boolean | undefined | null>;
const qs = (p: Params) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== "" && v !== false) s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : "";
};
const enc = encodeURIComponent;

export interface LibraryQuery {
  type?: string; tag?: string; category?: string; section?: string; favorite?: boolean;
  archived?: "exclude" | "only" | "include"; date_field?: "updated" | "created"; date_from?: string; date_to?: string;
  sort?: string; limit?: number; offset?: number; confidence?: string; tower?: string;
}
export interface SearchQuery {
  type?: string; category?: string; tag?: string; date_from?: string; date_to?: string; archived?: string; limit?: number;
  tower?: string;
}

export const api = {
  status: () => req<Status>("GET", "/api/status"),
  meta: () => req<Meta>("GET", "/api/meta"),
  dashboard: () => req<Dashboard>("GET", "/api/dashboard"),
  library: (p: LibraryQuery) => req<LibraryPage>("GET", `/api/library${qs(p as Params)}`),
  list: (p: { section?: string; type?: string; status?: string; tag?: string; aspect?: string; sort?: string; limit?: number; include_system?: boolean; archived?: string }) =>
    req<DocSummary[]>("GET", `/api/documents${qs(p)}`),
  get: (id: string) => req<Doc>("GET", `/api/documents/${enc(id)}`),
  create: (d: Record<string, unknown>) => req<Doc>("POST", "/api/documents", d),
  update: (id: string, d: { base_hash: string; frontmatter: Record<string, unknown>; body: string; change_reason?: string }) =>
    req<Doc>("PUT", `/api/documents/${enc(id)}`, d),
  patch: (id: string, set: Record<string, unknown>, unset: string[] = [], reason?: string) =>
    req<Doc>("PATCH", `/api/documents/${enc(id)}`, { set, unset, reason }),
  trash: (id: string) => req<{ moved_to: string }>("DELETE", `/api/documents/${enc(id)}`),
  visit: (id: string) => req<unknown>("POST", `/api/documents/${enc(id)}/visit`),
  favorite: (id: string, value: boolean) => req<Doc>("POST", `/api/documents/${enc(id)}/favorite`, { value }),
  archive: (id: string, value: boolean, reason?: string) => req<Doc>("POST", `/api/documents/${enc(id)}/archive`, { value, reason }),
  duplicate: (id: string) => req<Doc>("POST", `/api/documents/${enc(id)}/duplicate`),
  relate: (id: string, target: string, rel: string) => req<Doc>("POST", `/api/documents/${enc(id)}/relations`, { target, rel }),
  unrelate: (id: string, target: string) => req<Doc>("DELETE", `/api/documents/${enc(id)}/relations/${enc(target)}`),
  toggleTask: (id: string, line: number, done: boolean, base_hash: string) =>
    req<Doc>("POST", `/api/documents/${enc(id)}/tasks`, { line, done, base_hash }),
  snapshot: (path: string) => req<{ frontmatter: Record<string, unknown>; body: string }>("GET", `/api/history${qs({ path })}`),
  capture: (d: { text?: string; title?: string; kind?: string; url?: string }) => req<Doc>("POST", "/api/inbox/capture", d),
  inbox: (status: string) => req<{ items: DocSummary[]; counts: Record<string, number> }>("GET", `/api/inbox${qs({ status })}`),
  inboxStatus: (id: string, status: string) => req<Doc>("POST", `/api/inbox/${enc(id)}/status`, { status }),
  convert: (id: string, d: { title: string; type: string; section: string; subfolder?: string; category?: string; tags: string[]; confidence: string; status?: string }) =>
    req<Doc>("POST", `/api/inbox/${enc(id)}/convert`, d),
  search: (q: string, p: SearchQuery = {}) => req<SearchHit[]>("GET", `/api/search${qs({ q, ...p })}`),
  suggest: (q: string) => req<{ titles: { id: string; title: string; type: string | null }[]; tags: { tag: string; n: number }[] }>("GET", `/api/search/suggest${qs({ q })}`),
  tags: () => req<{ tag: string; n: number }[]>("GET", "/api/tags"),
  categories: () => req<{ category: string; n: number }[]>("GET", "/api/categories"),
  projects: () => req<{ items: DocSummary[]; deadlines: DocSummary[]; counts: Record<string, number> }>("GET", "/api/projects"),
  graph: (include_archived = false) => req<GraphData>("GET", `/api/graph${qs({ include_archived })}`),
  activity: (limit = 50) => req<Activity[]>("GET", `/api/activity${qs({ limit })}`),
  importPreview: (files: File[]) => {
    const fd = new FormData();
    // a folder (or a dropped directory) keeps its relative path, so the origin is recorded
    files.forEach((f) => fd.append("files", f, (f as File & { relPath?: string }).relPath || f.webkitRelativePath || f.name));
    return req<ImportPreview[]>("POST", "/api/import/preview", fd);
  },
  importPending: () => req<ImportPreview[]>("GET", "/api/import/pending"),
  importFormats: () => req<{ kinds: Record<string, string[]>; archives: string[]; accept: string[]; ocr: boolean }>("GET", "/api/import/formats"),
  towers: () => req<TowerCount[]>("GET", "/api/towers"),
  tower: (key: string, limit = 12) => req<TowerPage>("GET", `/api/towers/${enc(key)}${qs({ limit })}`),
  importCommit: (items: ImportItem[]) => req<ImportResult[]>("POST", "/api/import/commit", { items }),
  importDiscard: (token: string) => req<unknown>("DELETE", `/api/import/${enc(token)}`),
  onboarding: () => req<OnboardingCandidate[]>("GET", "/api/onboarding"),
  onboardingApply: (keys: string[]) => req<{ created: string[] }>("POST", "/api/onboarding", { keys }),
  scan: () => req<unknown>("POST", "/api/index/scan"),
  rebuild: () => req<unknown>("POST", "/api/index/rebuild"),
};

export const docUrl = (id: string) => `/doc/${enc(id)}`;
