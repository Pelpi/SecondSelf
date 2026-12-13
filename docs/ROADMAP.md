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

## Phase 3 — Intelligence layer ✅
- [x] Provider adapters over official REST APIs: Anthropic, OpenAI, Gemini, OpenAI-compatible, Ollama —
      chat, streaming, structured output, embeddings, model discovery, connection test
- [x] Provider management in the interface (add, test, replace / remove key, remove), model per task
      (conversation, fast, advanced, embedding, local); no automatic fallback, ever
- [x] Keys in the OS keyring or a 0600 file in the state folder; never in the vault, logs, audit or API responses
- [x] Privacy modes LOCAL / ASSISTED / CONNECTED with a preview of what leaves the computer, excluded
      sections, `private: true`, a passage cap in connected mode; visible mode indicator
- [x] RAG: heading-aware chunks, built-in local index, optional provider embeddings, hybrid search with
      reasons, verified citations, explicit "not found"
- [x] Lo Scrittoio del Bibliotecario: streaming, history, titles, edit and resend, regenerate, copy,
      clickable citations tied to a source panel, follow-up questions, model override, scope filter
- [x] Search modes: keywords / by meaning / ask the library
- [x] Memory engine: candidates with evidence, review (accept, edit, reject, merge), change of mind vs
      contradiction, historical memories with validity dates and history
- [x] Link suggestions with evidence and approval; graph exploration (themes across areas, shared
      topics across projects, ideas linked to projects)
- [x] Knowledge operations from the document page: summary, project brief, memory proposals, link
      search, cataloguing proposals — all proposals or reading aids
- [x] AI conversation import (ChatGPT, Claude, Gemini Takeout, Markdown, JSON) with preview and duplicates
- [x] Context Bridge: presets, formats, token budget, separate files (zip), editable before copy, save to the vault
- [x] Maintenance page (local checks), audit log with clear
- [x] Tests: 25 new backend tests (providers on recorded wire formats, privacy, RAG evaluation set with
      recall@3 ≥ 0.85 and no answer for unrelated questions, memory, relations, import, bridge, audit); e2e flow re-run

### Not done in Phase 3 (honest list)
- [ ] Adapters are tested against recorded request/response formats, not against the live APIs:
      a real key or a running Ollama is needed to confirm each provider end to end
- [ ] The built-in index is lexical, not semantic (see ARCHITECTURE §7); semantic search needs an embedding model
- [ ] Token counts are estimates (≈ 4 characters per token) except where a provider returns usage
- [ ] Chats live in `state/ai.db` on each computer: they are not synchronized between devices
- [ ] Gemini Takeout has no conversation ids: activity is grouped by day, and each group is one "conversation"
- [ ] No scheduled or background AI processing (by design); every operation is started by the user
- [ ] Graph: dragging to create links, filters by relation type and saved layouts are still missing
- [ ] Historical comparison over time ("ambitions in 2025 vs today") is not implemented
- [ ] AI-assisted classification inside the file importer (the cataloguing proposal works per document after import)
- [ ] Phone layouts of the new pages were not polished screen by screen

## SELF CASTLE — The Knowledge Castle ✅
Evolution of the same app (backend, database, vault, importer, RAG, Ollama unchanged in role).
See [SELF_CASTLE.md](SELF_CASTLE.md) for the audit, map, plan and limits.
- [x] New identity: name, logo, favicon, window title, desktop icon and shortcut script
- [x] Home: low-poly 3D castle (diorama after the reference image) with real counts, fly-in, drag-and-drop; SVG fallback
- [x] Four towers as logical views (`tower`, `tower_origin` in the index; explicit > section > words > type)
- [x] Tower pages, tower filter/facet in the archive, tower on document cards and in the document sheet
- [x] Ingestion Chamber: folders, ZIP, HTML, JSONL, XLSX, SVG, images, audio, video, code; integrity; resumable staging; tower suggestion and optional AI proposal
- [x] Callimaco: renamed librarian, tower scopes, state portrait, trust labels on sources
- [x] Graph: tower colours, cross-tower count, AI-suggested relations drawn apart
- [x] Personal tower protection for external providers; Ollama generation settings and concurrency limit
- [x] Desktop mode: app window (pywebview / Edge-Chrome app / browser), single instance, Ollama start/stop, clean shutdown
- [x] Drawer menu (hidden until opened)

### Not done in SELF CASTLE (honest list)
- No audio/video transcription; OCR only if Tesseract + pytesseract are installed
- No packaged installer (.exe/.msi): the app still runs from `start.bat` with Python
- Git repositories are imported as folders of files (history is not read)
- Vault section names stay as they are (Italian/English mix); towers are views on top of them

## The living knowledge castle ✅
See [SELF_CASTLE.md](SELF_CASTLE.md) §7–14.
- [x] Building registry in the vault (`castle.json`, versioned history), four original towers protected
- [x] Exterior: dynamic buildings with distinct architecture, paths and footbridges, fast fly-in through the door
- [x] Interiors: floors, rooms, doors, stairs, furniture by room kind, bookcases with real documents as objects
- [x] Assisted and free (WASD) navigation, breadcrumbs, list view everywhere, deep links to shelf and document
- [x] Document card in the room: preview, details, links, logical move to another room or building
- [x] Architect's Workshop: create, edit, rooms and rules, map move, archive, restore, delete (documents kept)
- [x] Callimaco: castle places and source locations, "organize this structure" proposal with approval
- [x] Ollama: think off at top level, num_ctx 4096, num_predict 1024, temperature 0.3, keep_alive 5m

### Not done in the living castle (honest list)
- One room layout per floor (furniture and materials vary, the plan does not); no free floor-plan editor
- At most 8 shelves per room (small groups are merged)

## The living castle: inhabitants and daily discoveries ✅
See [LIVING_CASTLE.md](LIVING_CASTLE.md).
- [x] Six residents (Callimaco + archivist, cartographer, inventor, chronicler, researcher) sharing one local model, with prompts, tools and permissions
- [x] Persistent job queue: statuses, dedupe, retries, timeouts, cancel, resume, rate limit, quiet hours, waits while the 3D view is in use
- [x] Daily Council (stored once per day), Discoveries/Rediscoveries/Opportunities, Notice Board and Research Board with review actions
- [x] Chronicles (day/week/month) from recorded events only; Markdown/PDF export, archive into the vault
- [x] Knowledge Garden with explicit stage criteria; Observatory
- [x] Residents in the 3D castle driven by real job state; Council table in 3D
- [x] Environment: day/night, seasons, local weather, water and wind shaders, quality modes, 2D view
- [x] Graceful degradation when the local model is unreachable

### Not done (honest list)
- Residents do not walk inside the 3D interiors
- No background service: residents work only while the app is open (by design, no consent asked yet)

## Phase 4 — Reliability
- [ ] Automatic + manual backups (zip of the vault, in the state folder), backup history, restore
- [ ] Integrity checks (YAML validity, broken links, duplicate ids, orphan history)
- [ ] Conflict resolution assistant (side-by-side merge of `sync-conflict` files)
- [ ] Performance pass with 10k+ documents; smaller three.js chunk
- [ ] Complete user documentation: backup/restore, AI provider configuration
