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
| 11 | Two devices initializing an empty vault at the same time could both seed it. | Initialize on one device first; the seed marker (`00_SYSTEM/_seed_applied.md`) is synced. Documented in the Syncthing guide. |
| 12 | Personal data exposure. | Backend binds to `127.0.0.1` only; no telemetry; AI mode is LOCAL until Phase 3, where every external call requires explicit user action. |

## 2. Components

```
┌─────────────────────────── Browser (React + TS + Tailwind) ───────────────────────────┐
│ Dashboard · Identity · Knowledge · Projects · Ideas · Timeline · Relationships · Inbox │
│ Document view/editor · Ctrl+K search · Settings (paths, index, sync status)            │
└──────────────────────────────────────┬────────────────────────────────────────────────┘
                                       │ REST /api  (127.0.0.1 only)
┌──────────────────────────────────────┴────────────────────────────────────────────────┐
│ FastAPI app (main.py)                                                                 │
│  ├─ knowledge.py   Knowledge engine: create/update/trash, history, concurrency        │
│  ├─ storage.py     File storage: Markdown+YAML parse/serialize, atomic writes, paths  │
│  ├─ indexer.py     SQLite + FTS5 index, incremental scan, links/backlinks, search     │
│  ├─ watcher        (in main.py) background polling of the vault                       │
│  ├─ vault_init.py  Folder structure, system docs, templates, seed profile             │
│  ├─ ai/            Phase 3 — provider adapters (Claude, OpenAI, Gemini, compat, Ollama)│
│  ├─ ingest/        Phase 3 — import & extraction pipeline with review queue           │
│  └─ backup/        Phase 4 — backups, restore, integrity checks                        │
└───────────────┬──────────────────────────────────────────────┬────────────────────────┘
                │                                              │
     VAULT (synced, canonical)                      STATE (per device, never synced)
     ~/SECOND-SELF/*.md                              index.db · settings.json
                                                     (Phase 3: secrets.json; Phase 4: backups/)
```

Single process, no Docker, no microservices: `start.bat` creates the Python venv, builds the
UI once, then runs uvicorn, which serves both `/api` and the built SPA.

## 3. Data flow

* **Write through the app**: API → `Knowledge` → hash check → snapshot old version → atomic write → index that single file.
* **Write outside the app** (Syncthing, Obsidian, a text editor): the watcher sees a changed mtime/size → reindexes the file. Parse errors are reported, never fatal.
* **Read**: the index answers lists/search; opening a document reads the file itself (always fresh) and reindexes it if its hash differs.
* **Rebuild**: delete `index.db` or press *Ricostruisci indice* — the index is recreated from Markdown.

## 4. Index schema (SQLite, `INDEX_VERSION` = 4)

* `documents(path PK, id, title, type, status, confidence, …, body, excerpt, mtime_ns, size, hash, parse_error)`
* `tags(path, tag)` · `links(src_path, target, rel, origin)` — `origin` is `frontmatter` or `wikilink`
* `docs_fts` — FTS5, `unicode61 remove_diacritics 2` (accent-insensitive for Italian), bm25 weights title 8 › tags 4 › body 1
* When `INDEX_VERSION` changes, tables are dropped and rebuilt automatically.

Semantic search (Phase 3) will add an `embeddings` table in the same per-device DB behind a
`VectorStore` interface, populated by a local embedding model; FTS stays the default.

## 5. Decisions & rejected alternatives

* **No ORM** — a handful of SQL statements; fewer dependencies.
* **Polling instead of `watchdog`** — more reliable with synced folders, one dependency less.
* **No React Query / state library** — a 20-line `useApi` hook is enough at this size.
* **shadcn/ui style without the CLI runtime** — primitives live in `frontend/src/components/ui.tsx` with the same conventions; Radix-based shadcn components can be added later when a component really needs them (dialogs with focus traps, menus).
* **Backend dependencies**: fastapi, uvicorn, pydantic, PyYAML. That's all.
