// Typed client for the local SECOND SELF backend.

export type Confidence = "confirmed" | "extracted" | "inferred" | "unverified" | "outdated";

export interface DocSummary {
  path: string; id: string; has_id: number; title: string; type: string | null;
  category: string | null; status: string | null; confidence: Confidence | null; source: string | null;
  created: string | null; updated: string | null; event_date: string | null;
  identity_aspect: string | null; section: string; tags: string[]; excerpt: string;
  word_count: number; parse_error: string | null;
}

export interface Link { target: string; rel: string; origin: string; doc: DocSummary | null }
export interface Backlink { path: string; id: string; title: string; type: string | null; section: string; rel: string }
export interface HistoryEntry {
  saved_at: string; device: string; action: string; path: string; reason: string;
  previous_hash: string; new_hash: string | null; snapshot: string;
}

export interface Doc extends DocSummary {
  body: string; hash: string; frontmatter: Record<string, unknown>;
  outgoing: Link[]; backlinks: Backlink[]; history: HistoryEntry[];
}

export interface SearchHit {
  path: string; id: string; title: string; type: string | null; section: string; category: string | null;
  status: string | null; confidence: Confidence | null; source: string | null; updated: string | null;
  created: string | null; tags: string[]; snippet: string; score: number; related_count: number;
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
  generic_statuses: string[]; identity_aspects: string[];
}

export interface Dashboard {
  metrics: Record<string, number>;
  active_projects: DocSummary[]; projects_to_review: DocSummary[]; recent: DocSummary[];
  inbox: DocSummary[]; goals: DocSummary[];
  recent_connections: { src_id: string; src_title: string; dst_id: string; dst_title: string; rel: string }[];
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public body: any) { super(message); }
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = typeof data?.detail === "string" ? data.detail : `Errore ${res.status}`;
    throw new ApiError(res.status, detail, data);
  }
  return data as T;
}

const qs = (p: Record<string, string | number | boolean | undefined | null>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : "";
};

export const api = {
  status: () => req<Status>("GET", "/api/status"),
  meta: () => req<Meta>("GET", "/api/meta"),
  dashboard: () => req<Dashboard>("GET", "/api/dashboard"),
  list: (p: { section?: string; type?: string; status?: string; tag?: string; aspect?: string; sort?: string; limit?: number; include_system?: boolean }) =>
    req<DocSummary[]>("GET", `/api/documents${qs(p)}`),
  get: (id: string) => req<Doc>("GET", `/api/documents/${encodeURIComponent(id)}`),
  create: (d: Record<string, unknown>) => req<Doc>("POST", "/api/documents", d),
  update: (id: string, d: { base_hash: string; frontmatter: Record<string, unknown>; body: string; change_reason?: string }) =>
    req<Doc>("PUT", `/api/documents/${encodeURIComponent(id)}`, d),
  trash: (id: string) => req<{ moved_to: string }>("DELETE", `/api/documents/${encodeURIComponent(id)}`),
  snapshot: (path: string) => req<{ frontmatter: Record<string, unknown>; body: string }>("GET", `/api/history${qs({ path })}`),
  capture: (text: string) => req<Doc>("POST", "/api/inbox/capture", { text }),
  search: (q: string, p: { type?: string; section?: string } = {}) => req<SearchHit[]>("GET", `/api/search${qs({ q, ...p })}`),
  tags: () => req<{ tag: string; n: number }[]>("GET", "/api/tags"),
  scan: () => req<unknown>("POST", "/api/index/scan"),
  rebuild: () => req<unknown>("POST", "/api/index/rebuild"),
};
