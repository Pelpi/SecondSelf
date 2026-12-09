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

## Phase 2 — Knowledge management ✅
- [x] Document system: create / edit / duplicate / archive / restore / trash; inline metadata editing
      (type, status, confidence, category, event date, tags); per-type icon and colour
- [x] Markdown editor: write / split / preview, formatting toolbar, Ctrl+S, unsaved-changes guard,
      clickable checklists in the preview
- [x] Knowledge Library: views by category / type / tag / modified / created / favorites / archived,
      grid & list, sorting, multi-filters with facet counts, paginated loading (60 per page)
- [x] Search: FTS5 over title, body, tags and metadata (Italian type names included), highlighted
      matches, filters (type, category, tag, date range, archived), suggestions, related results,
      keyboard navigation, recent searches, Ctrl+K palette with actions
- [x] Inbox: capture kinds, statuses (unprocessed / in review / accepted / rejected / archived),
      conversion to a permanent document keeping the same id; nothing discarded silently
- [x] Projects: status, priority, start/target dates, objective, tasks & milestones parsed from
      checklists, progress, deadlines, knowledge linked to active projects
- [x] Typed relationships picked from a list (11 relation types), backlinks, removal
- [x] Knowledge graph (React Flow) — pulled forward from Phase 3: type filters, orphans, search,
      neighbour highlight, typed edge labels, minimap
- [x] Dashboard v2: metrics, continue where you left off, active / to-review projects, recent
      modified & created, knowledge by type, favorites, inbox, activity log
- [x] Offline import (MD, TXT, PDF, DOCX, JSON, CSV) — pulled forward from Phase 3: staging preview,
      editable metadata, originals kept in `99_ASSETS/`, hash-based duplicate detection; no AI
- [x] Optional onboarding: draft documents created only when the user picks them (no auto-seed)
- [x] Activity log of actions (create, edit, archive, relate, import…; favorites excluded) in `_history`
- [x] Tests: 24 backend tests (incl. 600-document performance test) + end-to-end browser flow

### Not done in Phase 2 (honest list)
- [ ] Diff view between history versions; restore a version (snapshots are viewable, not restorable)
- [ ] Bulk tag rename / merge, saved filters
- [ ] Splitting one inbox capture into several items
- [ ] Rich WYSIWYG editing (the editor is Markdown + live preview)
- [ ] Confidence filter in the Library and in search
- [ ] Hierarchical / clustered graph layout (current layout is a simple deterministic force layout)
- [ ] OCR for scanned PDFs; HTML and AI-conversation-export import
- [ ] True list virtualization (the Library loads pages progressively instead)
- [ ] "Recently opened" is per device (stored in the index) and resets if `index.db` is deleted

## Phase 3 — Advanced
- [ ] Graph: create links by dragging, filter by relation type, saved layouts
- [ ] AI adapters: Anthropic, OpenAI, Gemini, OpenAI-compatible, Ollama — keys in the state folder only
- [ ] Modes LOCAL / ASSISTED / CONNECTED, with a visible indicator of what is sent and where
- [ ] RAG over FTS (+ optional local embeddings), answers citing document ids; "not in the knowledge base" when unsupported
- [ ] AI-assisted import: classification and extraction proposals on top of the offline importer (HTML, AI conversation exports) → review → approve/edit/reject
- [ ] AI-assisted profile proposals (never auto-applied); suggested links with explanations
- [ ] Context export packages (universal, professional, creative, technical, per project, Claude/ChatGPT-ready, compact)
- [ ] Historical comparison ("ambitions in 2025 vs today") from `_history`

## Phase 4 — Reliability
- [ ] Automatic + manual backups (zip of the vault, in the state folder), backup history, restore
- [ ] Integrity checks (YAML validity, broken links, duplicate ids, orphan history)
- [ ] Conflict resolution assistant (side-by-side merge of `sync-conflict` files)
- [ ] Performance pass with 10k+ documents; code-splitting the UI (single JS bundle is ~790 kB today)
- [ ] Complete user documentation: backup/restore, AI provider configuration
