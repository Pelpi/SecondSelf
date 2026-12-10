# SECOND SELF — Architecture

## Principle

> The data belongs to the user. The AI is replaceable. The knowledge base is permanent.

Everything follows from one decision: **Markdown files are the single source of truth.**
SQLite, search indexes, embeddings and caches are derived data that can be deleted and rebuilt
at any time. If the application disappeared tomorrow, the vault would remain a complete,
readable, portable knowledge base.

## 1. Risks identified in the specification, and how they are resolved

| # | Risk / conflict | Resolution |
|---|---|---|
| 1 | Syncing a live SQLite database between two PCs corrupts it. | The index lives in a **per-device state folder outside the vault** (`%LOCALAPPDATA%\SecondSelf`). The app refuses to start if the state folder is inside the vault. |
| 2 | Editing on two PCs → Syncthing `*.sync-conflict-*` files. | Conflict files are detected on every scan, never indexed as documents, and listed in the UI (sidebar status + Settings). |
| 3 | The app overwrites a file that changed on disk while the user was editing it (e.g. synced from the laptop). | **Optimistic concurrency**: every save carries the hash of the version that was edited. If the file changed, the save is rejected (HTTP 409) and the user's text is preserved in `00_SYSTEM/_conflicts/`. |
| 4 | "Never delete old information" vs. editable documents. | Every app save snapshots the previous version to `00_SYSTEM/_history/<id>/<timestamp>-<device>.md` + a `.json` with reason/device/hashes. Delete = move to `00_SYSTEM/_trash/`. History is plain Markdown and is synced. |
| 5 | Half-written files picked up by the synchronizer. | Atomic writes: temporary dotfile in the same folder + `fsync` + `os.replace`. `.stignore` excludes the temp files. |
| 6 | Links break when files are moved/renamed. | Identity is the frontmatter `id`, not the path. Links (`related`, `[[id]]`) reference ids. |
| 7 | Filesystem events are unreliable on synced folders. | A polling scanner (default every 3 s) compares mtime+size; reading a document also re-checks its hash. Cheap for tens of thousands of files. |
| 8 | Spec forbids assuming old projects are active but has no "unknown" status. | Added `unknown` ("Da confermare"). |
| 9 | Spec forbids placeholder buttons but the nav includes Phase 3 features. | Those pages exist and say clearly what is coming and what already works; no fake controls. |
| 10 | Duplicate ids (e.g. a file copied by hand). | Detected on scan and reported in Settings. |
| 11 | Two devices initializing an empty vault at the same time could both write the same system files. | Initialize on one device first (documented in the Syncthing guide). Since Phase 2 nothing personal is seeded automatically: the optional onboarding creates drafts only when the user picks them, and skips any that already exist. |
| 12 | Personal data exposure. | Backend binds to `127.0.0.1` only; no telemetry; AI mode is LOCAL until Phase 3, where every external call requires explicit user action. |

## 2. Components

```
┌──────────────────────── Browser (React 19 + TS + Tailwind 4 + React Flow) ────────────────────────┐
│ Dashboard · Inbox · Library · Projects · Graph · Timeline · Favorites · Identity · Import ·        │
│ Onboarding · Search · Document view/editor (+ contextual right panel) · Settings · Ctrl+K palette  │
└──────────────────────────────────────────┬────────────────────────────────────────────────────────┘
                                           │ REST /api  (127.0.0.1 only)
┌──────────────────────────────────────────┴────────────────────────────────────────────────────────┐
│ FastAPI app (main.py) — endpoints, error mapping (404 / 409 / 400), SPA serving                    │
│  ├─ knowledge.py   create / update / patch / duplicate / archive / favorite / trash, typed         │
│  │                 relations, project tasks, inbox capture & convert, activity log, concurrency     │
│  ├─ importer.py    offline import: stage (extract + preview) → commit; attachments, dedup          │
│  ├─ storage.py     Markdown+YAML parse/serialize, atomic writes, safe paths                         │
│  ├─ indexer.py     SQLite + FTS5: scan, search, suggest, library facets, graph, activity, access    │
│  ├─ watcher        (in main.py) background polling of the vault                                     │
│  ├─ vault_init.py  folder structure, system docs, templates, optional onboarding drafts            │
│  ├─ ai/            Phase 3 — provider adapters (Claude, OpenAI, Gemini, compat, Ollama)             │
│  └─ backup/        Phase 4 — backups, restore, integrity checks                                     │
└───────────────┬──────────────────────────────────────────────────┬────────────────────────────────┘
                │                                                  │
     VAULT (synced, canonical)                          STATE (per device, never synced)
     ~/SECOND-SELF/*.md                                  index.db · settings.json · import_staging/
     99_ASSETS/ (imported originals)                     (Phase 3: secrets.json; Phase 4: backups/)
     00_SYSTEM/_history (snapshots + action log)
```

Single process, no Docker, no microservices: `start.bat` creates the Python venv, builds the
UI once, then runs uvicorn, which serves both `/api` and the built SPA.

### Phase 2 additions in short
* **Partial updates** (`PATCH`) do a read-modify-write of the frontmatter under a lock, so toggling
  a favorite or a task never clobbers a concurrent body edit; body edits (`PUT`) still require the
  `base_hash` of the version being edited. Task toggles also carry `base_hash`.
* **Archive** and **favorite** are frontmatter flags (`archived`, `favorite`), so they sync.
* **Activity log**: every action (except toggling a favorite) writes a small JSON entry in `00_SYSTEM/_history/<id>/`; a Markdown
  snapshot is written only when content changes. The index reads these into the `activity` table.
* **Inbox convert** moves the file into its target section and keeps the same `id`, so links survive.
* **Import** is two-step. `stage` extracts text into the per-device `import_staging/` folder and
  returns a preview; nothing touches the vault until `commit`. Originals are copied to
  `99_ASSETS/<kind>/<year>/<hash8>-<name>` and linked with a relative path from a `## Fonte` footer.
  The SHA-256 of the original is stored as `source_hash` to detect duplicates. Limits: 50 MB per
  file; CSV previews capped at 300 rows (the full file stays attached). DOCX is parsed with the
  standard library (`zipfile` + `ElementTree`); DTD/entity declarations are refused. PDF text is
  extracted with `pypdf` (no OCR).

## 3. Data flow

* **Write through the app**: API → `Knowledge` → hash check → snapshot old version → atomic write → index that single file.
* **Write outside the app** (Syncthing, Obsidian, a text editor): the watcher sees a changed mtime/size → reindexes the file. Parse errors are reported, never fatal.
* **Read**: the index answers lists/search; opening a document reads the file itself (always fresh) and reindexes it if its hash differs.
* **Rebuild**: delete `index.db` or press *Ricostruisci indice* — the index is recreated from Markdown.

## 4. Index schema (SQLite, `INDEX_VERSION` = 6)

* `documents(path PK, id, title, type, category, status, confidence, source, created, updated,
  event_date, priority, start_date, target_date, favorite, archived, inbox_status, source_hash,
  tasks_total, tasks_done, progress, section, tags, excerpt, frontmatter, body, …, hash, parse_error)`
* `tags(path, tag)` · `links(src_path, target, rel, origin)` — `origin` is `frontmatter` or `wikilink`
* `docs_fts` — FTS5 over `title, tags, meta, body`; `unicode61 remove_diacritics 2` (accent-insensitive
  for Italian); bm25 weights favour title › tags › metadata › body. `meta` holds category, status and
  the Italian type name, so "progetto" finds projects.
* `activity(key, doc_id, at, device, action, reason, title)` — rebuilt from `_history/*.json`.
* `access(doc_id, at)` — "recently opened", **per device only**: it is not in the vault, so it is lost
  if `index.db` is deleted. Everything else is rebuilt from Markdown.
* When `INDEX_VERSION` changes, tables are dropped and rebuilt automatically.

Semantic search (Phase 3) will add an `embeddings` table in the same per-device DB behind a
`VectorStore` interface, populated by a local embedding model; FTS stays the default.

Measured on the test machine with 600 generated documents: full scan ≈ 0.4 s, library / search /
graph / dashboard queries 5–80 ms.

## 5. Decisions & rejected alternatives

* **No ORM** — a handful of SQL statements; fewer dependencies.
* **Polling instead of `watchdog`** — more reliable with synced folders, one dependency less.
* **No React Query / state library** — a 20-line `useApi` hook is enough at this size.
* **shadcn/ui style without the CLI runtime** — primitives live in `frontend/src/components/ui.tsx` with the same conventions; Radix-based shadcn components can be added later when a component really needs them (dialogs with focus traps, menus).
* **Backend dependencies**: fastapi, uvicorn, pydantic, PyYAML, pypdf (PDF text), python-multipart (uploads).
* **Frontend dependencies** beyond React/Vite/Tailwind: react-router, react-markdown + remark-gfm,
  lucide-react, @xyflow/react (2D graph), motion (transitions), three + @react-three/fiber +
  @react-three/drei (3D scenes), @fontsource (fonts bundled locally: no font CDN).
* **Graph layout**: a small deterministic force layout in the browser instead of a layout library
  (dagre/elk) — same positions on every load, no extra dependency; good up to a few hundred nodes.
* **No list virtualization library**: the Library loads 60 items per page progressively.

## 6. Visual identity layer ("the personal library")

A presentation layer on top of Phase 2; the backend, the API and the Markdown format are unchanged
(the only backend addition is a `confidence` filter/facet on `/api/library`).

* **Rooms** (`frontend/src/lib/rooms.ts`) group document types into six rooms with a name, a colour
  token and a destination. They are a *view*: nothing about rooms is stored in the vault.
* **Tokens**: colours, fonts and radii are CSS variables in `index.css` (dark and light theme).
  Fonts: Instrument Serif (display), Newsreader (reading), Geist and Geist Mono (interface, data).
* **3D is optional and lazy.** `three/KnowledgeCore.tsx` (Ingresso) and `three/Graph3D.tsx` (Grafo →
  Spazio) are separate chunks loaded with `React.lazy` only when WebGL is available. Without WebGL,
  or with reduced motion / power saving, the Ingresso shows an SVG drawing of the same data and the
  graph stays 2D. Render loops pause when the scene is off screen or the tab is hidden.
* **Every visual element is derived from the index**: volume counts, arcs between rooms, graph
  nodes and edges, "related on the same shelf" (shared tags). Nothing is decorative data.
* **Transitions**: route changes use the View Transitions API through react-router (the document
  title morphs from list to page); component motion uses `motion`, and both honour
  `prefers-reduced-motion`.
* **Code splitting**: every page is its own chunk. Entry ≈ 500 kB (React, router, motion, UI);
  three.js ≈ 925 kB, loaded only by the 3D scenes; React Flow ≈ 190 kB, only on the graph.

## 7. Intelligence layer (Phase 3)

All code lives in `backend/app/ai/`; the frontend talks to it through `/api/ai/*`
(`frontend/src/lib/ai.ts`). Markdown stays the only source of truth: everything the layer keeps on
its own is **derived and per device**, in the state folder, and can be deleted and rebuilt.

| Module | Role |
|---|---|
| `store.py` | `state/ai.db` (chunks, FTS, vectors, candidates, chats, audit), `ai.json` (modes, providers without keys, task routing), `SecretStore` (OS keyring when the optional `keyring` package is installed, otherwise `secrets.json` with mode 0600) |
| `providers.py` | One adapter per provider over the official REST APIs with `httpx` (no SDKs): Anthropic, OpenAI, Gemini, OpenAI-compatible, Ollama. Chat, streaming, structured output, embeddings, token estimate, model discovery. Keys travel only in headers and are masked in errors |
| `privacy.py` | The single gate every model call goes through: `local` refuses non-local providers; `assisted` answers 428 with a preview (documents, passages, characters, tokens) until the user approves; `connected` sends without asking, but only within scope (excluded sections, `private: true`, a maximum number of passages) |
| `chunking.py`, `embeddings.py`, `retrieval.py` | Heading-aware chunks; vectors keyed by chunk hash + embedder id (re-used when a file moves); hybrid retrieval = reciprocal-rank fusion of FTS and vectors, metadata filters, a boost for linked neighbours, a boost for documents of the type the question names, max 3 passages per document, a reason for every passage |
| `rag.py` | The Librarian: prepare (all guards run before streaming starts) → stream (SSE). Citations are checked against the passages actually sent; invalid `[n]` are removed and reported. No passages → the answer says so |
| `memory.py` | Memory candidates with passage, confidence, temporal status, related memories. Candidates whose passage is not in the document are dropped. Accepting writes a Markdown memory document (`memory: true`, history, sources, `valid_from` / `valid_until`); "I changed my mind" supersedes, "contradiction" keeps both and flags them |
| `relations.py` | Link suggestions from local similarity (plus shared words or tags with the lexical index), evidence passages, optional model review of the relation type; graph exploration queries on real links |
| `operations.py` | Summaries, analyses, comparisons, project briefs (reading aids, saved only on request as `inferred`), cataloguing proposals (applied only field by field on approval) |
| `conv_import.py` | ChatGPT / Claude / Gemini (Takeout) / Markdown / JSON conversation exports → staged preview → Markdown documents in `14_AI_CONTEXT/conversazioni/`. Missing dates stay missing; duplicates detected by content hash |
| `bridge.py` | Context packs built locally (no model): presets for Claude (XML tags), ChatGPT, Gemini, generic; Markdown / text / JSON; token budget enforced on the final text; every excluded item listed with its reason |
| `maintenance.py` | Local checks only (inbox, missing metadata, orphans, duplicates, stale projects, contradictions, pending proposals) |
| `api.py` | Router; maps errors to 428 (approval with preview), 403 (privacy), 409 (not configured), 502 (provider failed — "no other provider was used") |

Rules enforced in code and covered by `tests/test_ai.py`: no automatic fallback between providers;
nothing AI-generated becomes a confirmed fact without a click; no background job sends data out
(only local embeddings are computed automatically); the audit log stores operation, provider, model,
external yes/no, document ids and outcome — never keys, prompts or text.

The built-in embedder (`builtin:hash-768-v1`) is **lexical**: hashed words, stems and character
4-grams. It runs anywhere with no download and handles inflections and near-paraphrases, but it does
not know synonyms. Assigning an embedding model (for example `nomic-embed-text` on Ollama) switches
retrieval to real semantic vectors; the index re-embeds on request.
