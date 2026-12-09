# Roadmap & milestones

## Minimum viable product
A private vault you can trust and use every day:
vault structure + schema · Markdown persistence · rebuildable SQLite/FTS5 index · dashboard ·
browse / view / edit / create · quick capture · full-text search (Ctrl+K) · history of every edit ·
sync-safe behaviour (conflict detection, stale-edit protection) · one-command start.
**Status: delivered with Phase 1.**

## Phase 1 — Foundation ✅
- [x] Environment inspection, project architecture, storage model
- [x] Markdown + YAML persistence with atomic writes
- [x] SQLite index + FTS5, incremental polling scan, rebuild from Markdown
- [x] Vault initialization: 16 sections, system docs, templates, `.stignore`, provisional seed profile
- [x] Frontend shell: sidebar (11 sections), Ctrl+K search, light/dark theme, Italian i18n layer
- [x] Dashboard with metrics, active/unconfirmed projects, recent, inbox, goals, recent connections, quick capture
- [x] Pulled forward from Phase 2 (needed for a usable MVP): document view/edit/create, history viewer, Identity aspects view, Projects by status, Knowledge browser with tag filter, Timeline (event vs record dates), Inbox processing, search page
- [x] Tests: 10 backend tests + end-to-end browser check

## Phase 2 — Knowledge management
- [ ] Richer project page: tasks/milestones parsed from checklists, related skills & people panels
- [ ] Relationship editor (typed relations picked from a list, not typed ids)
- [ ] Inbox triage: move to section, change type, split a capture into several items
- [ ] Attachments upload into `99_ASSETS/` with relative links
- [ ] Bulk tag management, saved filters
- [ ] Diff view between history versions; restore a version

## Phase 3 — Advanced
- [ ] Knowledge graph (React Flow): filters by category/relation, highlight neighbours, create links
- [ ] AI adapters: Anthropic, OpenAI, Gemini, OpenAI-compatible, Ollama — keys in the state folder only
- [ ] Modes LOCAL / ASSISTED / CONNECTED, with a visible indicator of what is sent and where
- [ ] RAG over FTS (+ optional local embeddings), answers citing document ids; "not in the knowledge base" when unsupported
- [ ] Import pipeline (MD, TXT, PDF, DOCX, JSON, CSV, HTML, AI conversation exports) → review queue → approve/edit/reject
- [ ] AI-assisted profile proposals (never auto-applied); suggested links with explanations
- [ ] Context export packages (universal, professional, creative, technical, per project, Claude/ChatGPT-ready, compact)
- [ ] Historical comparison ("ambitions in 2025 vs today") from `_history`

## Phase 4 — Reliability
- [ ] Automatic + manual backups (zip of the vault, in the state folder), backup history, restore
- [ ] Integrity checks (YAML validity, broken links, duplicate ids, orphan history)
- [ ] Conflict resolution assistant (side-by-side merge of `sync-conflict` files)
- [ ] Performance pass with 10k+ documents; code-splitting the UI
- [ ] Complete user documentation: backup/restore, AI provider configuration
