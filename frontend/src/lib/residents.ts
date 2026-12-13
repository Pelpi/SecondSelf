// Client for the inhabitants of the castle (agents, queue, Council, boards, chronicles, garden, observatory).
import { req } from "./api";

export type AgentId = "callimaco" | "archivist" | "cartographer" | "inventor" | "chronicler" | "researcher";
export type JobStatus = "queued" | "running" | "completed" | "needs_review" | "failed" | "cancelled";
export interface DocRef { id: string; title: string; type: string | null; section: string | null; tower: string | null }
export interface ResultItem { title: string; why: string; documents?: DocRef[]; confidence?: number; data?: Record<string, any> }
export interface ResultSection { key: string; title: string; items: ResultItem[]; total?: number }
export interface JobResult {
  summary: string; sections?: ResultSection[]; documents: string[]; sources: DocRef[]; confidence?: number;
  notices?: string[]; model?: string | null; model_note?: string | null; report?: string; skipped?: boolean;
  [k: string]: any;
}
export interface Job {
  id: string; agent: AgentId; kind: string; description: string; params: Record<string, any>; status: JobStatus;
  priority: number; trigger: string; parent: string | null; period: string | null; created: string; started: string | null;
  finished: string | null; attempts: number; documents: string[]; result: JobResult | null; sources: DocRef[];
  confidence: number | null; error: string | null; model: string | null; progress: { text: string; at: string } | null;
  deduplicated?: boolean; children?: Job[];
}
export interface AgentState {
  state: "working" | "queued" | "idle"; label: string; detail: string | null; job: string | null;
  last: { id: string; description: string; status: JobStatus; finished: string | null; summary: string | null } | null;
}
export interface Permission { key: string; label: string; state: string; state_label: string }
export interface Agent {
  id: AgentId; name: string; title: string; role: string; personality: string; skills: string[];
  place: { label: string; where: string; room: string }; color: string; accent: string; pose: string; tasks: string[];
  permissions: Permission[]; status: AgentState; enabled?: boolean;
}
export interface ResidentsSettings {
  council: "manual" | "on_open" | "morning" | "evening"; on_import: boolean; weekly_chronicle: boolean; monthly_chronicle: boolean;
  use_model_in_background: boolean; max_discoveries: number; max_quests: number;
  kinds: Record<"discovery" | "rediscovery" | "opportunity", boolean>; agents: Record<string, boolean>;
  quiet_hours: [number, number]; silent: boolean; include_private_tower: boolean; max_model_jobs_per_hour: number; job_timeout: number;
}
export interface QueueStatus {
  queued: Record<string, number>; running: Job[]; interactive: boolean; quiet_hours: boolean;
  model: { provider: string; model: string; local: boolean } | null; model_calls_last_hour: number; worker: boolean;
}
export interface ResidentsOverview {
  agents: Agent[]; queue: QueueStatus; settings: ResidentsSettings; note: string; unread: number; task_labels: Record<string, string>;
}
export interface Notice {
  id: string; board: "notice" | "quest"; kind: string; title: string; body: string; data: Record<string, any>;
  agent: AgentId | null; job: string | null; confidence: number | null; status: string; period: string | null;
  project: string | null; created: string; updated: string; job_detail?: Job | null;
}
export interface Report<T = any> { id: string; kind: string; period: string; title: string; data: T; created: string; job: string | null; archived_doc: string | null }
export interface CouncilData {
  message: string; period: string; intro: string | null; intro_cited: number[]; model: string | null; model_note: string | null;
  contributions: { agent: AgentId; name: string; title: string; job: string; status: JobStatus; summary: string;
    highlights: { section: string; items: ResultItem[] }[]; model: string | null; model_note: string | null; notices: string[]; report?: string }[];
  discoveries: string[]; quests: string[]; trigger: string;
}
export interface ChronicleData {
  period_kind: "day" | "week" | "month"; start: string; end: string; label: string; empty: boolean;
  facts: { n: number; text: string; kind: string; documents: DocRef[] }[]; narrative: string | null; cited: number[];
  model: string | null; model_note: string | null;
}
export interface Plant {
  id: string; tower: string; tower_name: string; category: string; name: string; stage: string; growth: string;
  stage_label: string; growth_label: string; criteria: string[]; private: boolean;
  metrics: { documents: number; words: number; linked: number; other_areas: number; confirmed: number; outdated: number;
    days_since_update: number | null; projects: number; ideas: number };
  tags: string[]; history: [string, number][]; connected_to: string[];
}
export interface PlantDetail extends Plant {
  documents: { id: string; title: string; type: string | null; status: string | null; confidence: string | null; created: string | null; updated: string | null; word_count: number }[];
  events: { at: string; action: string; reason: string; title: string; doc_id: string }[];
  all_criteria: Record<string, string>; stage_labels: Record<string, string>;
}
export interface Observatory {
  structures: { slug: string; name: string; kind: string; kind_label: string; private: boolean; rooms: number; documents: number }[];
  totals: { documents: number; explicit_links: number; suggested_links: number; towers: number; buildings: number; rooms: number };
  most_developed: Plant[]; least_developed: Plant[]; garden_stages: Record<string, number>;
  active_projects: { id: string; title: string; updated: string | null; status: string | null }[];
  evolution: { month: string; created: number; updated: number }[]; new_relations: number;
  tower_links: { a: string; b: string; n: number }[];
  residents: { id: AgentId; name: string; title: string; week: Record<string, number> }[];
  ai: { chat: { provider: string; model: string; local: boolean } | null; mode: string; embedder: any; queue: QueueStatus };
}

const enc = encodeURIComponent;
export const residents = {
  overview: () => req<ResidentsOverview>("GET", "/api/residents"),
  agent: (id: string) => req<Agent & { jobs: Job[]; events: LogEvent[]; note: string }>("GET", `/api/residents/${enc(id)}`),
  jobs: (p: { status?: string; agent?: string; limit?: number } = {}) =>
    req<{ jobs: Job[] }>("GET", `/api/residents/jobs?${new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]))}`),
  job: (id: string) => req<Job>("GET", `/api/residents/jobs/${enc(id)}`),
  submit: (agent: string, kind: string, params: Record<string, unknown> = {}, force = false) =>
    req<Job>("POST", "/api/residents/jobs", { agent, kind, params, force }),
  cancel: (id: string) => req<Job>("POST", `/api/residents/jobs/${enc(id)}/cancel`),
  retry: (id: string) => req<Job>("POST", `/api/residents/jobs/${enc(id)}/retry`),
  interactive: (active: boolean) => req<unknown>("POST", "/api/residents/interactive", { active }),
  settings: () => req<ResidentsSettings>("GET", "/api/residents/settings"),
  saveSettings: (patch: Partial<ResidentsSettings>) => req<ResidentsSettings>("PATCH", "/api/residents/settings", patch),
  log: (limit = 300) => req<{ events: LogEvent[] }>("GET", `/api/residents/log?limit=${limit}`),
  councilToday: () => req<{ report: Report<CouncilData> | null; job: Job | null; mode: string }>("GET", "/api/council/today"),
  councilOpen: () => req<{ report: Report<CouncilData> | null; job: Job | null }>("POST", "/api/council/open"),
  convene: (force = false) => req<Job>("POST", `/api/council/convene${force ? "?force=true" : ""}`),
  councils: () => req<{ reports: Report[] }>("GET", "/api/council/reports"),
  council: (period: string) => req<Report<CouncilData>>("GET", `/api/council/reports/${enc(period)}`),
  board: (board: "notice" | "quest", status = "open") => req<{ items: Notice[]; unread: number }>("GET", `/api/board?board=${board}&status=${status}`),
  unread: () => req<{ unread: number; quests: number }>("GET", "/api/board/unread"),
  notice: (id: string) => req<Notice>("GET", `/api/board/${enc(id)}`),
  act: (id: string, action: string, project?: string) =>
    req<{ notice: Notice; job?: string; quest?: string; document?: string }>("POST", `/api/board/${enc(id)}/action`, { action, project }),
  readAll: () => req<unknown>("POST", "/api/board/read-all"),
  chronicles: () => req<{ reports: Report[] }>("GET", "/api/chronicles"),
  chronicle: (id: string) => req<Report<ChronicleData>>("GET", `/api/chronicles/${enc(id)}`),
  writeChronicle: (period: "day" | "week" | "month", date?: string, force = false) =>
    req<Job>("POST", "/api/chronicles", { period, date, force }),
  archiveChronicle: (id: string) => req<{ id: string; title: string }>("POST", `/api/chronicles/${enc(id)}/archive`),
  chronicleMarkdownUrl: (id: string) => `/api/chronicles/${enc(id)}/markdown`,
  garden: () => req<{ plants: Plant[]; criteria: Record<string, string>; stage_labels: Record<string, string> }>("GET", "/api/garden"),
  plant: (id: string) => req<PlantDetail>("GET", `/api/garden/plant?id=${enc(id)}`),
  observatory: () => req<Observatory>("GET", "/api/observatory"),
};
export interface LogEvent { id: number; at: string; actor: string; action: string; target: string | null; detail: string }

export const STATUS_LABEL: Record<JobStatus, string> = {
  queued: "In coda", running: "In corso", completed: "Completato", needs_review: "Da rivedere", failed: "Non riuscito", cancelled: "Annullato",
};
export const STATUS_TONE: Record<JobStatus, "neutral" | "accent" | "ok" | "warn" | "danger" | "info"> = {
  queued: "neutral", running: "accent", completed: "ok", needs_review: "info", failed: "danger", cancelled: "neutral",
};
export const KIND_LABEL: Record<string, string> = {
  discovery: "Scoperta", rediscovery: "Riscoperta", opportunity: "Opportunità", proposal: "Proposta", review: "Da rivedere",
  link: "Collegamento trovato", task_done: "Compito completato", council: "Consiglio", chronicle: "Cronaca",
  project: "Progetto", inbox: "Inbox", complete: "Da completare", write_note: "Nota da scrivere", study_path: "Percorso di studio",
  from_notice: "Dalla Bacheca",
};
export const TRIGGER_LABEL: Record<string, string> = {
  manual: "su richiesta", schedule: "programmato", recovered: "recuperato all'apertura", import: "nuovi contenuti", open: "apertura del giorno",
};
/** Who is who, for the UI before the overview has loaded (mirrors backend/app/residents/agents.py). */
export const AGENT_LOOK: Record<AgentId, { name: string; title: string; color: string; accent: string }> = {
  callimaco: { name: "Callimaco", title: "Il Bibliotecario", color: "#7a4fb8", accent: "#d4ab62" },
  archivist: { name: "Ilaria", title: "L'Archivista", color: "#4f7fb8", accent: "#efe6d4" },
  cartographer: { name: "Marco", title: "Il Cartografo", color: "#4f9d8c", accent: "#e2c48a" },
  inventor: { name: "Ada", title: "L'Inventrice", color: "#e07a2f", accent: "#c9486e" },
  chronicler: { name: "Teodoro", title: "Il Cronista", color: "#a8643a", accent: "#d4a283" },
  researcher: { name: "Sofia", title: "La Ricercatrice", color: "#8a72b8", accent: "#cdbfe3" },
};
