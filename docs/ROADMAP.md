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
- [ ] Confidence filter in search (the Library has it since the visual-identity pass)
- [ ] Hierarchical / clustered graph layout (current layout is a simple deterministic force layout)
- [ ] OCR for scanned PDFs; HTML and AI-conversation-export import
- [ ] True list virtualization (the Library loads pages progressively instead)
- [ ] "Recently opened" is per device (stored in the index) and resets if `index.db` is deleted

## Phase 2 complement — Visual identity & UX ✅
- [x] Design system: palette (obsidian, charcoal, ivory, parchment, bronze, sage, burgundy), dark and
      light themes, editorial serif + Geist + mono, fonts bundled locally
- [x] Ingresso (dashboard) with a live summary sentence, rooms and a 3D rotunda built from real counts
      and links; SVG fallback without WebGL
- [x] Navigation: sidebar with rooms, top bar with breadcrumbs, Ctrl+K palette, Ctrl+J capture from anywhere
- [x] Library: per-type covers, grid / list / collection (spines) / timeline layouts, featured and
      recently opened, confidence filter, all Phase 2 filters kept
- [x] Reading room: reading, editing and focus modes, table of contents, backlinks, related by tags,
      title transition from lists
- [x] Projects, Inbox, Timeline ("La Cronaca"), Search, Identity, Settings, Import restyled
- [x] Graph: 2D plane + 3D space grouped by room, camera glides to the selection; minimap fixed
- [x] Toasts, quiet loading states, reduced-motion support, responsive down to tablet
- [x] Checked by screenshots at 1440, 1280 and 834 px in both themes; 25 backend tests; end-to-end flow re-run

### Not done in the visual pass (honest list)
- [ ] three.js chunk is ~925 kB (lazy, but large); no further tree-shaking attempted
- [ ] "Sullo stesso scaffale" uses shared tags only (no semantic similarity until Phase 3)
- [ ] 3D graph regions are the fixed rooms, not user categories; no 3D edge labels
- [ ] Phone layouts (< 640 px) work but were not polished screen by screen
- [ ] No automated visual-regression tests (checks were manual screenshots)

## Visual redesign — The Great Library ✅

- Palette in pietra, pergamena, noce, bronzo e blu mediterraneo; tema chiaro "luce del giorno", scuro "lampade a olio".
- Tipografia: Cormorant Garamond (titoli), EB Garamond (lettura), Geist e Geist Mono.
- Navigazione per dipartimenti (Il Grande Archivio, Lo Scriptorium, Le Sale di Lettura, Il Laboratorio, La Camera delle Idee, L'Archivio Personale, Le Cronache, Il Catalogo, Lo Scrittoio del Bibliotecario), ognuno con una descrizione semplice.
- Atrio con colonnato 3D (R3F): ogni rotolo negli armadi è un documento reale; fallback SVG senza WebGL, rendering solo quando visibile, niente movimento con reduced motion.
- Documenti come manoscritti catalogati: segnatura (sala · tipo · anno) ricavata dai metadati reali; sala di lettura su pergamena.

### Not done in the redesign (honest list)
- Le transizioni 3D tra le sale e l'esplorazione 3D delle singole collezioni non sono implementate: solo l'atrio usa la scena 3D.
- Il grafo 3D usa ancora la scena precedente, ricolorata dalla nuova palette.
- "Aggiunti in 7 giorni" si basa sugli ultimi 8 documenti restituiti dal backend: mostra "8+" quando sono tutti recenti.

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
- [ ] Performance pass with 10k+ documents; smaller three.js chunk
- [ ] Complete user documentation: backup/restore, AI provider configuration
