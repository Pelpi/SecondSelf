// Client for the intelligence layer (/api/ai). Keys are sent once and never read back.
import { ApiError, type ImportClassification } from "./api";

export type Mode = "local" | "assisted" | "connected";
export interface ModelInfo { name: string; label: string; capabilities: string[] }
export interface ProviderInfo {
  id: string; kind: string; label: string; base_url: string; models: ModelInfo[]; status: string; status_detail: string;
  local: boolean; has_key: boolean; needs_key: boolean; kind_label: string;
}
export interface Route { provider: string; model: string }
export interface AIStatus {
  mode: Mode; mode_info: Record<Mode, string>; modes: Mode[];
  providers: ProviderInfo[]; kinds: Record<string, { label: string; base_url: string; needs_key: boolean }>;
  tasks: Record<string, Route | null>; task_labels: Record<string, string>;
  chat: { provider: string; provider_id: string; model: string; local: boolean } | null;
  embedder: { id: string; label: string; local: boolean; semantic: boolean }; embed_error: string | null;
  index: { chunks: number; documents: number; embedded: number; distinct: number };
  excluded_sections: string[]; connected_max_sources: number; maintenance_ai: boolean;
  secret_backend: string; external_enabled: boolean;
  protect_personal_tower?: boolean; generation?: Generation;
}
export interface Generation { temperature: number | null; num_ctx: number | null; keep_alive: string | null; num_predict: number | null; think: boolean | null; max_concurrency: number }
export interface TryResult { ok: boolean; text: string; ms: number; detail: string; model: string }
export interface Source {
  n: number; chunk_id: string; doc_id: string; title: string; type: string | null; section: string; path: string;
  heading: string; text: string; start_line: number; end_line: number; confidence: string | null;
  created: string | null; event_date: string | null; source: string | null; tags: string[];
  score: number; similarity: number | null; reasons: string[]; tower?: string | null;
  /** where the document stands in the castle (building → floor → room → shelf), when known */
  location?: import("./castle").Location;
}
export interface ChatMessage {
  role: "user" | "assistant"; content: string; at: string; id?: string; provider?: string; model?: string;
  external?: boolean; grounded?: boolean; withheld?: number; sources?: Source[]; cited?: number[];
  invalid_citations?: number[]; followups?: string[];
  /** places of the castle that match the question (Callimaco can open them) */
  places?: import("./castle").Place[];
  /** the inhabitant who answered (absent: Callimaco, as always) and who handed the question over */
  agent?: { id: string; name: string; title: string } | null;
  delegated_by?: string | null;
}
export interface Chat { id: string; title: string; created: string; updated: string; messages: ChatMessage[] }
export interface Preview {
  operation: string; provider: string; model?: string; documents: string[]; passages: number; characters: number;
  estimated_tokens: number; withheld?: number; history_messages?: number; note?: string;
}
export interface Candidate<T = any> { id: string; kind: string; status: string; created: string; updated: string; data: T }
export interface MemoryCandidate {
  content: string; memory_type: string; source_doc_id: string; source_title: string; passage: string;
  confidence: number; extracted_at: string; valid_from: string | null; temporal: string; conflict: boolean;
  related: { memory_id: string; relation: string; note?: string; title?: string; content?: string }[];
  provider: string; model: string; external: boolean;
}
export interface Memory {
  id: string; title: string; path: string; type: string; memory_type: string; status: "current" | "historical";
  content: string; valid_from: string | null; valid_until: string | null; confidence: string;
  conflicts_with: string[]; supersedes: string | null; superseded_by: string | null;
  history: { at: string; action: string; note?: string; content?: string; previous?: string }[];
  sources: { id: string; passage: string }[]; updated: string;
}
export interface RelationCandidate {
  source: string; source_title: string; source_type: string; target: string; target_title: string; target_type: string;
  relation: string; confidence: number; explanation: string; shared_tags: string[]; method: string; reviewed_by: string | null;
  evidence: { similarity: number; source_passage: { heading: string; text: string }; target_passage: { heading: string; text: string } } | null;
}
export interface OpResult {
  text: string; sources: Source[]; cited?: number[]; invalid_citations?: number[]; grounded: boolean;
  provider: string | null; model: string | null; external: boolean; withheld?: number;
}
export interface AuditEntry {
  id: number; at: string; operation: string; provider: string | null; model: string | null; external: boolean;
  sources: string[]; affected: string[]; outcome: string; detail: string;
}
export interface BridgeResult {
  preset: string; preset_label: string; format: string; budget: number; estimated_tokens: number; documents: number;
  items: { section: string; doc_id: string; title: string; type: string; confidence: string; text: string; reason: string; truncated?: boolean }[];
  excluded: { title: string; doc_id: string; why: string; section: string }[];
  sections: Record<string, number>; empty_sections: string[]; coverage: number; content: string;
  files: Record<string, string>; note: string;
}
export interface ConvPreview {
  token: string; format: string; platform_label: string; filename: string; total: number;
  conversations: { index: number; title: string; platform: string; conversation_id: string | null; created: string | null;
    updated: string | null; messages: number; user_messages: number; characters: number; first_message: string;
    warnings: string[]; duplicate_of: { id: string; title: string } | null }[];
}

export class ApprovalNeeded extends Error {
  constructor(public preview: Preview) { super("Approvazione richiesta"); }
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(url, {
    method, headers: body !== undefined && !isForm ? { "Content-Type": "application/json" } : undefined,
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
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
type Ov = { provider: string; model: string } | null | undefined;

export const ai = {
  /** AI proposal for a staged import (a suggestion only: nothing is applied or saved). */
  classifyImport: (token: string, approved = false) =>
    req<ImportClassification>("POST", `/api/import/${enc(token)}/classify`, { approved }),
  status: () => req<AIStatus>("GET", "/api/ai/status"),
  setMode: (mode: Mode) => req<AIStatus>("PUT", "/api/ai/mode", { mode }),
  settings: (s: Partial<{ excluded_sections: string[]; connected_max_sources: number; maintenance_ai: boolean; protect_personal_tower: boolean; generation: Generation }>) =>
    req<AIStatus>("PUT", "/api/ai/settings", s),
  addProvider: (p: { kind: string; label?: string; base_url?: string; api_key?: string }) => req<ProviderInfo>("POST", "/api/ai/providers", p),
  patchProvider: (id: string, p: { label?: string; base_url?: string; api_key?: string; clear_key?: boolean }) =>
    req<ProviderInfo>("PATCH", `/api/ai/providers/${enc(id)}`, p),
  removeProvider: (id: string) => req<unknown>("DELETE", `/api/ai/providers/${enc(id)}`),
  testProvider: (id: string) => req<ProviderInfo>("POST", `/api/ai/providers/${enc(id)}/test`),
  tryModel: (id: string, model: string) => req<TryResult>("POST", `/api/ai/providers/${enc(id)}/try`, { model }),
  setTask: (task: string, r: Route | null) => req<AIStatus>("PUT", `/api/ai/tasks/${task}`, r ?? {}),
  sync: () => req<any>("POST", "/api/ai/index/sync"),
  rebuild: () => req<any>("POST", "/api/ai/index/rebuild"),
  embed: (approved = false) => req<any>("POST", "/api/ai/index/embed", { approved }),
  search: (q: string, mode: string, filters: Record<string, unknown>, approved = false) =>
    req<{ results: Source[]; embedder: { label: string; local: boolean; semantic: boolean } }>("POST", "/api/ai/search", { q, mode, filters, approved, k: 20 }),
  chats: () => req<{ id: string; title: string; created: string; updated: string }[]>("GET", "/api/ai/chats"),
  chat: (id: string) => req<Chat>("GET", `/api/ai/chats/${enc(id)}`),
  renameChat: (id: string, title: string) => req<Chat>("PATCH", `/api/ai/chats/${enc(id)}`, { title }),
  deleteChat: (id: string) => req<unknown>("DELETE", `/api/ai/chats/${enc(id)}`),
  memory: () => req<{ memories: Memory[]; candidates: Candidate<MemoryCandidate>[]; recent: Candidate<MemoryCandidate>[];
    unprocessed: { id: string; title: string; type: string; section: string; updated: string }[]; types: Record<string, string> }>("GET", "/api/ai/memory"),
  extract: (doc_id: string, approved = false, override?: Ov) => req<{ created: Candidate<MemoryCandidate>[]; dropped_without_evidence: number; provider: string; model: string; external: boolean }>(
    "POST", "/api/ai/memory/extract", { doc_id, approved, override }),
  acceptMemory: (cid: string, b: { content?: string; memory_type?: string; title?: string; valid_from?: string; resolution?: string; target?: string }) =>
    req<any>("POST", `/api/ai/memory/candidates/${cid}/accept`, b),
  rejectMemory: (cid: string) => req<unknown>("POST", `/api/ai/memory/candidates/${cid}/reject`),
  mergeMemory: (cid: string, memory_id: string, content?: string) => req<any>("POST", `/api/ai/memory/candidates/${cid}/merge`, { memory_id, content }),
  historical: (id: string, note?: string) => req<any>("POST", `/api/ai/memory/${enc(id)}/historical`, { note }),
  current: (id: string) => req<any>("POST", `/api/ai/memory/${enc(id)}/current`),
  resolve: (id: string, other: string) => req<any>("POST", `/api/ai/memory/${enc(id)}/resolve`, { other }),
  relations: () => req<{ candidates: Candidate<RelationCandidate>[] }>("GET", "/api/ai/relations"),
  suggestRelations: (doc_id?: string) => req<{ created: Candidate<RelationCandidate>[]; embedder: string }>("POST", "/api/ai/relations/suggest", { doc_id }),
  reviewRelation: (cid: string, approved = false) => req<Candidate<RelationCandidate>>("POST", `/api/ai/relations/${cid}/review`, { approved }),
  acceptRelation: (cid: string, relation?: string) => req<any>("POST", `/api/ai/relations/${cid}/accept`, { relation }),
  rejectRelation: (cid: string) => req<unknown>("POST", `/api/ai/relations/${cid}/reject`),
  neighbourhood: (id: string, depth = 2) => req<any>("GET", `/api/ai/graph/neighbourhood/${enc(id)}?depth=${depth}`),
  bridges: () => req<{ tags: { tag: string; sections: string[]; areas: number; documents: number }[]; documents: any[] }>("GET", "/api/ai/graph/bridges"),
  cross: (a: string[], b: string[]) => req<{ links: any[]; shared_tags: any[] }>("GET", `/api/ai/graph/cross?a=${a.join(",")}&b=${b.join(",")}`),
  ideasProjects: () => req<{ pairs: any[] }>("GET", "/api/ai/graph/ideas-projects"),
  topics: () => req<{ topics: { tag: string; projects: { id: string; title: string }[] }[] }>("GET", "/api/ai/graph/topics"),
  summarize: (kind: string, target: string, chronological = false, approved = false) =>
    req<OpResult>("POST", "/api/ai/ops/summarize", { kind, target, chronological, approved }),
  analyze: (analysis: string, kind: string, target: string, approved = false) =>
    req<OpResult>("POST", "/api/ai/ops/analyze", { analysis, kind, target, approved }),
  compare: (a: string, b: string, approved = false) => req<OpResult>("POST", "/api/ai/ops/compare", { a, b, approved }),
  brief: (project_id: string, approved = false) => req<OpResult>("POST", "/api/ai/ops/brief", { project_id, approved }),
  organize: (doc_id: string, approved = false) => req<any>("POST", "/api/ai/ops/organize", { doc_id, approved }),
  organizeList: () => req<{ candidates: Candidate[] }>("GET", "/api/ai/ops/organize"),
  acceptOrganize: (cid: string, fields?: string[]) => req<any>("POST", `/api/ai/ops/organize/${cid}/accept`, { fields }),
  rejectOrganize: (cid: string) => req<unknown>("POST", `/api/ai/ops/organize/${cid}/reject`),
  saveResult: (title: string, text: string, sources: Source[], kind: string) => req<any>("POST", "/api/ai/ops/save", { title, text, sources, kind }),
  convPreview: (file: File) => { const fd = new FormData(); fd.append("file", file, file.name); return req<ConvPreview>("POST", "/api/ai/conversations/preview", fd); },
  convDetail: (token: string, i: number) => req<any>("GET", `/api/ai/conversations/${token}/${i}`),
  convCommit: (token: string, indexes: number[], allow_duplicates = false) =>
    req<{ created: { id: string; title: string }[]; skipped: { title: string; duplicate_of: string }[] }>("POST", "/api/ai/conversations/commit", { token, indexes, allow_duplicates }),
  bridgeOptions: () => req<{ presets: Record<string, string>; sections: Record<string, string>; formats: string[] }>("GET", "/api/ai/bridge/options"),
  bridge: (b: Record<string, unknown>) => req<BridgeResult>("POST", "/api/ai/bridge", b),
  bridgeSave: (title: string, content: string, preset: string) => req<any>("POST", "/api/ai/bridge/save", { title, content, preset }),
  maintenance: () => req<{ findings: Record<string, any[]>; counts: Record<string, number>; checked: number; note: string }>("GET", "/api/ai/maintenance"),
  audit: () => req<AuditEntry[]>("GET", "/api/ai/audit"),
  clearAudit: () => req<unknown>("DELETE", "/api/ai/audit"),
};

/** Ask the Librarian; streams server-sent events. Throws ApprovalNeeded before any streaming. */
export async function ask(body: Record<string, unknown>, onEvent: (ev: any) => void, signal?: AbortSignal): Promise<void> {
  const res = await fetch("/api/ai/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (res.status === 428) throw new ApprovalNeeded((await res.json()).detail.preview);
  if (!res.ok || !res.body) {
    const d = await res.json().catch(() => null);
    throw new ApiError(res.status, typeof d?.detail === "string" ? d.detail : `Errore ${res.status}`, d);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (chunk.startsWith("data: ")) onEvent(JSON.parse(chunk.slice(6)));
    }
  }
}

export const MODE_LABEL: Record<Mode, string> = { local: "Locale", assisted: "Assistita", connected: "Connessa" };
export const FOLLOW_MARK = "<<<SEGUITI>>>";
export const visibleAnswer = (t: string) => t.split(FOLLOW_MARK)[0];
