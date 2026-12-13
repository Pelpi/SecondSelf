"""SELF CASTLE (formerly SECOND SELF) — local FastAPI application.

Serves the REST API under /api and, when built, the React interface.
Binds to 127.0.0.1 by default: never exposed to the network.
"""
from __future__ import annotations

import mimetypes
import threading
import time
from contextlib import asynccontextmanager
from datetime import date, timedelta
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import __version__
from .castle import Castle, CastleError
from .config import Settings, load_settings
from .importer import ImportError_, Importer, skipped_path
from .indexer import LIST_COLUMNS, Index
from .knowledge import ConflictError, Knowledge, NotFound
from .schema import (CAPTURE_KINDS, GENERIC_STATUSES, IDENTITY_ASPECTS, INBOX_STATUSES, PRIORITIES,
                     PROJECT_STATUSES, RELATION_TYPES, SECTIONS, CaptureIn, Confidence, ConvertIn,
                     DocumentIn, DocumentUpdate, ImportItem, KType, PatchIn, RelationIn, TaskToggleIn)
from .storage import StorageError, Vault
from .towers import TOWERS, describe as describe_towers, normalize_key as normalize_tower
from .vault_init import init_vault, onboarding_candidates, onboarding_document
from .ai.api import build_router as build_ai_router, guarded as ai_guarded
from .residents import Residents
from .residents.api import build_router as build_residents_router
from .ai.bridge import ContextBridge
from .ai.conv_import import ConversationImporter
from .ai.maintenance import Maintenance
from .ai.memory import MemoryEngine
from .ai.operations import Operations
from .ai.rag import Librarian
from .ai.relations import Relations
from .ai.service import AI

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"

# Python guesses content types from the Windows registry, where ".js" is often mapped to
# "text/plain": browsers then refuse to run the interface's module scripts and show a
# blank page. Register the web types explicitly so the result is the same on every system.
WEB_TYPES = (("text/javascript", ".js"), ("text/javascript", ".mjs"), ("text/css", ".css"),
             ("image/svg+xml", ".svg"), ("application/json", ".json"), ("application/wasm", ".wasm"),
             ("font/woff2", ".woff2"), ("font/woff", ".woff"))


def register_web_types() -> None:
    for type_, ext in WEB_TYPES:
        mimetypes.add_type(type_, ext)


register_web_types()

# The page itself is never cached (after an update it must point to the new files);
# the hashed files under /assets never change, so they can be cached for good.
NO_CACHE = {"Cache-Control": "no-cache, no-store, must-revalidate"}


class Runtime:
    """Holds the live components; built once at startup."""

    def __init__(self, settings: Settings):
        self.settings = settings
        self.vault = Vault(settings.vault_dir)
        self.created_on_init = init_vault(self.vault)
        self.index = Index(settings.index_db, self.vault)
        # THE LIVING CASTLE: buildings, rooms and shelves over the same index (castle.json in the vault)
        self.castle = Castle(self.vault, self.index)
        self.index.tower_rules = self.castle.rules
        self.castle.data()
        self.knowledge = Knowledge(self.vault, self.index, settings.device_name)
        self.importer = Importer(self.knowledge, settings.state_dir / "import_staging")
        self.importer.castle = self.castle
        # Intelligence layer (Phase 3): derived, per-device, rebuildable.
        self.ai = AI(settings.state_dir, self.index, self.knowledge, self.vault)
        self.ai.private_towers = self.castle.private_slugs
        self.ai.castle = self.castle
        self.librarian = Librarian(self.ai)
        self.memory = MemoryEngine(self.ai)
        self.relations = Relations(self.ai)
        self.ops = Operations(self.ai)
        self.bridge = ContextBridge(self.ai)
        self.maintenance = Maintenance(self.ai, self.memory, self.relations)
        self.conversations = ConversationImporter(self.knowledge, self.index, settings.state_dir / "conv_staging")
        # THE LIVING CASTLE: the inhabitants (agents, persistent queue, Council, boards) — per device, STATE folder.
        self.residents = Residents(self, settings.state_dir)
        self.started_at = time.time()
        self._stop = threading.Event()
        self._thread: Optional[threading.Thread] = None

    def start_watcher(self) -> None:
        """Poll the vault for external changes (Syncthing, other editors).

        Polling is deliberate: it is reliable on every OS and on synced folders,
        where filesystem notifications are often lost.
        """
        def loop():
            while not self._stop.wait(self.settings.scan_interval):
                try:
                    self.castle.data()           # picks up a castle.json synced from another device
                    self.index.scan()
                    self.ai.sync()  # chunks follow the index; only local embedders run automatically
                except Exception as e:  # keep the watcher alive, surface the error
                    self.index.status["state"] = "error"
                    self.index.status["errors"] = [{"path": "", "error": f"Scansione fallita: {e}"}]

        self._thread = threading.Thread(target=loop, name="vault-watcher", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self.residents.stop()


rt: Optional[Runtime] = None


def get_rt() -> Runtime:
    if rt is None:
        raise HTTPException(503, "Applicazione non inizializzata")
    return rt


@asynccontextmanager
async def lifespan(app: FastAPI):
    global rt
    rt = Runtime(load_settings())
    rt.index.scan()
    try:
        rt.ai.sync()
    except Exception:
        pass
    rt.start_watcher()
    rt.residents.start()
    yield
    rt.stop()


class Flag(BaseModel):
    value: bool = True
    reason: Optional[str] = None


class StatusIn(BaseModel):
    status: str


class CommitIn(BaseModel):
    items: list[ImportItem]


class KeysIn(BaseModel):
    keys: list[str]


def _call(fn, *args, **kwargs):
    """Map engine exceptions to HTTP errors."""
    try:
        return fn(*args, **kwargs)
    except NotFound:
        raise HTTPException(404, "Documento non trovato")
    except ConflictError as e:
        raise HTTPException(409, str(e))
    except (ValueError, StorageError, ImportError_) as e:
        raise HTTPException(400, str(e))


class ClassifyIn(BaseModel):
    approved: bool = False
    override: Optional[dict] = None


def ocr_available() -> bool:
    import importlib.util
    import shutil as _sh
    return bool(importlib.util.find_spec("pytesseract") and importlib.util.find_spec("PIL") and _sh.which("tesseract"))


def _tower_counts(ix, live: str) -> list[dict]:
    """Counts of the four original towers (kept for the existing interface)."""
    rows = {r["tower"]: r for r in ix._rows(
        f"SELECT tower, count(*) AS n, max(COALESCE(updated, created, '')) AS last FROM documents "
        f"WHERE {live} GROUP BY tower")}
    return [{"key": k, **TOWERS[k], "n": rows.get(k, {}).get("n", 0), "last": rows.get(k, {}).get("last") or None}
            for k in TOWERS]


def _castle_call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except KeyError:
        raise HTTPException(404, "Luogo del castello non trovato")
    except (CastleError, StorageError) as e:
        raise HTTPException(400, str(e))


class StructureIn(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    building_type: Optional[str] = None
    primary_color: Optional[str] = None
    secondary_color: Optional[str] = None
    accent_color: Optional[str] = None
    icon: Optional[str] = None
    architecture_style: Optional[str] = None
    size: Optional[str] = None
    private: Optional[bool] = None
    ai_assign: Optional[bool] = None
    rules: Optional[dict] = None
    relations: Optional[list[str]] = None
    content_types: Optional[list[str]] = None
    rooms: Optional[list[dict]] = None
    floors: Optional[int] = None
    rooms_per_floor: Optional[int] = None
    room_names: Optional[list[str]] = None
    position: Optional[dict] = None
    order: Optional[int] = None


class MoveIn(BaseModel):
    x: Optional[float] = None
    z: Optional[float] = None
    auto: bool = False


def create_app(runtime: Optional[Runtime] = None) -> FastAPI:
    """`runtime` may be injected (tests); otherwise it is built at startup."""
    global rt
    if runtime is not None:
        rt = runtime
        app = FastAPI(title="SELF CASTLE", version=__version__)
    else:
        app = FastAPI(title="SELF CASTLE", version=__version__, lifespan=lifespan)

    # -- system ----------------------------------------------------------------
    @app.get("/api/status")
    def status():
        r = get_rt()
        s = r.index.status
        return {
            "version": __version__, "vault_dir": str(r.settings.vault_dir),
            "state_dir": str(r.settings.state_dir), "index_db": str(r.settings.index_db),
            "device_name": r.settings.device_name, "ai_mode": r.ai.mode,
            "documents": r.index.scalar("SELECT count(*) FROM documents"),
            "index": {k: s[k] for k in ("state", "last_scan_at", "last_scan_ms", "last_changes")},
            "conflicts": s["conflicts"], "errors": s["errors"], "duplicate_ids": s["duplicate_ids"],
            "scan_interval": r.settings.scan_interval,
        }

    @app.post("/api/index/rebuild")
    def rebuild():
        return get_rt().index.rebuild()

    @app.post("/api/index/scan")
    def scan():
        return get_rt().index.scan()

    @app.get("/api/meta")
    def meta():
        return {
            "sections": [{"key": k, **v} for k, v in SECTIONS.items()],
            "types": [t.value for t in KType],
            "confidences": [c.value for c in Confidence],
            "project_statuses": PROJECT_STATUSES, "generic_statuses": GENERIC_STATUSES,
            "inbox_statuses": INBOX_STATUSES, "priorities": PRIORITIES,
            "relation_types": RELATION_TYPES, "capture_kinds": list(CAPTURE_KINDS),
            "identity_aspects": IDENTITY_ASPECTS, "towers": describe_towers(),
        }

    # -- documents -------------------------------------------------------------
    @app.get("/api/documents")
    def list_documents(section: Optional[str] = None, type: Optional[str] = None,
                       status: Optional[str] = None, tag: Optional[str] = None,
                       aspect: Optional[str] = None, category: Optional[str] = None,
                       inbox_status: Optional[str] = None, favorite: bool = False,
                       archived: str = "exclude", sort: str = "updated",
                       limit: int = Query(200, ge=1, le=20000), include_system: bool = False,
                       tower: Optional[str] = None):
        return get_rt().index.list_docs(section, type, status, tag, aspect, sort, limit,
                                        exclude_system=not include_system, category=category, tower=tower,
                                        inbox_status=inbox_status, favorite=favorite, archived=archived)

    @app.get("/api/library")
    def library(type: Optional[str] = None, tag: Optional[str] = None, category: Optional[str] = None,
                section: Optional[str] = None, favorite: bool = False, archived: str = "exclude",
                date_field: str = "updated", date_from: Optional[str] = None, date_to: Optional[str] = None,
                sort: str = "updated", limit: int = Query(60, ge=1, le=500), offset: int = Query(0, ge=0),
                include_inbox: bool = False, confidence: Optional[str] = None, tower: Optional[str] = None):
        f = dict(type=type, tag=tag, category=category, section=section, favorite=favorite, confidence=confidence,
                 tower=tower,
                 archived=archived, date_field=date_field, date_from=date_from, date_to=date_to,
                 exclude_inbox=not include_inbox)
        ix = get_rt().index
        items, total = ix.query_docs(sort=sort, limit=limit, offset=offset, **f)
        return {"items": items, "total": total, "offset": offset, "facets": ix.facets(**f),
                "counts": {
                    "all": ix.query_docs(limit=1, exclude_inbox=True)[1],
                    "favorites": ix.query_docs(limit=1, favorite=True, exclude_inbox=True)[1],
                    "archived": ix.query_docs(limit=1, archived="only")[1],
                }}

    @app.get("/api/documents/{doc_id}")
    def get_document(doc_id: str):
        return _call(get_rt().knowledge.get, doc_id)

    @app.post("/api/documents", status_code=201)
    def create_document(data: DocumentIn):
        return _call(get_rt().knowledge.create, data)

    @app.put("/api/documents/{doc_id}")
    def update_document(doc_id: str, data: DocumentUpdate):
        try:
            return get_rt().knowledge.update(doc_id, data)
        except NotFound:
            raise HTTPException(404, "Documento non trovato")
        except ConflictError as e:
            return JSONResponse(status_code=409, content={
                "detail": str(e), "current_hash": e.current_hash, "saved_copy": e.saved_copy})
        except (ValueError, StorageError) as e:
            raise HTTPException(400, str(e))

    @app.patch("/api/documents/{doc_id}")
    def patch_document(doc_id: str, data: PatchIn):
        return _call(get_rt().knowledge.patch, doc_id, data.set, data.unset, data.reason)

    @app.delete("/api/documents/{doc_id}")
    def trash_document(doc_id: str, reason: Optional[str] = None):
        return {"moved_to": _call(get_rt().knowledge.trash, doc_id, reason)}

    @app.post("/api/documents/{doc_id}/visit")
    def visit(doc_id: str):
        get_rt().index.touch(doc_id)
        return {"ok": True}

    @app.post("/api/documents/{doc_id}/favorite")
    def favorite(doc_id: str, data: Flag):
        return _call(get_rt().knowledge.set_favorite, doc_id, data.value)

    @app.post("/api/documents/{doc_id}/archive")
    def archive(doc_id: str, data: Flag):
        return _call(get_rt().knowledge.set_archived, doc_id, data.value, data.reason)

    @app.post("/api/documents/{doc_id}/duplicate", status_code=201)
    def duplicate(doc_id: str):
        return _call(get_rt().knowledge.duplicate, doc_id)

    @app.post("/api/documents/{doc_id}/relations")
    def add_relation(doc_id: str, data: RelationIn):
        return _call(get_rt().knowledge.add_relation, doc_id, data.target, data.rel)

    @app.delete("/api/documents/{doc_id}/relations/{target}")
    def remove_relation(doc_id: str, target: str):
        return _call(get_rt().knowledge.remove_relation, doc_id, target)

    @app.post("/api/documents/{doc_id}/tasks")
    def toggle_task(doc_id: str, data: TaskToggleIn):
        return _call(get_rt().knowledge.toggle_task, doc_id, data.line, data.done, data.base_hash)

    @app.get("/api/history")
    def snapshot(path: str):
        try:
            return get_rt().knowledge.read_snapshot(path)
        except (NotFound, FileNotFoundError, StorageError):
            raise HTTPException(404, "Versione non trovata")

    @app.get("/api/tags")
    def tags():
        return get_rt().index._rows(
            "SELECT t.tag, count(*) AS n FROM tags t JOIN documents d ON d.path = t.path "
            "WHERE d.archived = 0 GROUP BY t.tag ORDER BY n DESC, t.tag LIMIT 1000")

    @app.get("/api/categories")
    def categories():
        return get_rt().index._rows(
            "SELECT category, count(*) AS n FROM documents WHERE category IS NOT NULL AND archived = 0 "
            "AND COALESCE(type,'') != 'system' GROUP BY lower(category) ORDER BY n DESC")

    @app.get("/api/assets")
    def asset(path: str):
        r = get_rt()
        if not path.startswith("99_ASSETS/") or ".." in path:
            raise HTTPException(404)
        try:
            p = r.vault.abs(path)
        except StorageError:
            raise HTTPException(404)
        if not p.is_file():
            raise HTTPException(404, "Allegato non trovato")
        return FileResponse(p)

    # -- inbox -----------------------------------------------------------------
    @app.post("/api/inbox/capture", status_code=201)
    def capture(data: CaptureIn):
        return _call(get_rt().knowledge.capture, data)

    @app.get("/api/inbox")
    def inbox(status: str = "unprocessed", limit: int = Query(500, le=5000)):
        ix = get_rt().index
        counts = {r["inbox_status"]: r["n"] for r in ix._rows(
            "SELECT inbox_status, count(*) AS n FROM documents WHERE inbox_status IS NOT NULL GROUP BY inbox_status")}
        items, _ = ix.query_docs(sort="created" if status != "unprocessed" else "modified", limit=limit,
                                 inbox_status=status, archived="include", exclude_system=False)
        return {"items": items, "counts": {s: counts.get(s, 0) for s in INBOX_STATUSES}}

    @app.post("/api/inbox/{doc_id}/status")
    def inbox_status(doc_id: str, data: StatusIn):
        return _call(get_rt().knowledge.set_inbox_status, doc_id, data.status)

    @app.post("/api/inbox/{doc_id}/convert")
    def inbox_convert(doc_id: str, data: ConvertIn):
        return _call(get_rt().knowledge.convert, doc_id, data)

    # -- search ------------------------------------------------------------------
    @app.get("/api/search")
    def search(q: str, type: Optional[str] = None, section: Optional[str] = None,
               category: Optional[str] = None, tag: Optional[str] = None,
               date_from: Optional[str] = None, date_to: Optional[str] = None,
               archived: str = "include", limit: int = Query(30, le=200), tower: Optional[str] = None):
        return get_rt().index.search(q, limit=limit, type=type, section=section, category=category, tag=tag,
                                     tower=tower,
                                     date_from=date_from, date_to=date_to, archived=archived)

    @app.get("/api/search/suggest")
    def suggest(q: str):
        return get_rt().index.suggest(q)

    # -- projects & graph ------------------------------------------------------------
    @app.get("/api/projects")
    def projects():
        ix = get_rt().index
        items = ix.list_docs(type_="project", limit=5000, archived="include")
        soon = (date.today() + timedelta(days=30)).isoformat()
        open_ = [p for p in items if not p["archived"] and p["status"] not in ("completed", "archived", "abandoned")]
        return {
            "items": items,
            "deadlines": sorted([p for p in open_ if p["target_date"] and p["target_date"] <= soon],
                                key=lambda p: p["target_date"]),
            "counts": {s: sum(1 for p in items if p["status"] == s and not p["archived"]) for s in PROJECT_STATUSES},
        }

    @app.get("/api/graph")
    def graph(include_archived: bool = False):
        return get_rt().index.graph(include_archived)

    # -- towers (logical views, SELF CASTLE) ----------------------------------------
    @app.get("/api/towers")
    def towers():
        ix = get_rt().index
        live = "COALESCE(type,'') != 'system' AND archived = 0 AND (inbox_status IS NULL OR inbox_status='accepted')"
        return _tower_counts(ix, live)

    @app.get("/api/towers/{key}")
    def tower(key: str, limit: int = Query(12, ge=1, le=200)):
        r = get_rt()
        try:
            s = r.castle.get(key)
        except KeyError:
            raise HTTPException(404, "Edificio sconosciuto")
        k = s["slug"]
        base = TOWERS.get(k) or {"label": s["name"], "short": s["name"], "description": s.get("description", ""),
                                 "private": bool(s.get("private"))}
        ix = r.index
        f = dict(tower=k, exclude_inbox=True)
        items, total = ix.query_docs(limit=limit, **f)
        return {
            **base, "key": k, "structure": r.castle.public(s), "total": total, "recent": items, "facets": ix.facets(**f),
            "favorites": ix.query_docs(limit=8, favorite=True, **f)[0],
            "projects": ix.query_docs(limit=8, type="project", **f)[0],
            "origins": ix._rows("SELECT tower_origin AS key, count(*) AS n FROM documents WHERE tower=? "
                                "AND archived=0 AND COALESCE(type,'')!='system' GROUP BY tower_origin", (k,)),
        }

    # -- the living castle: buildings, rooms, shelves -------------------------------------
    @app.get("/api/castle")
    def castle_summary(include_archived: bool = True):
        return get_rt().castle.summary(include_archived)

    @app.get("/api/castle/find")
    def castle_find(q: str = Query(..., min_length=1, max_length=300)):
        return get_rt().castle.find(q)

    @app.get("/api/castle/suggestions")
    def castle_suggestions():
        return get_rt().castle.suggestions()

    @app.get("/api/castle/locate/{doc_id}")
    def castle_locate(doc_id: str):
        return get_rt().castle.locate(doc_id)

    @app.post("/api/castle/structures", status_code=201)
    def castle_create(data: StructureIn):
        return _castle_call(get_rt().castle.create, data.model_dump(exclude_none=True))

    @app.get("/api/castle/structures/{slug}")
    def castle_layout(slug: str):
        return _castle_call(get_rt().castle.layout, slug)

    @app.put("/api/castle/structures/{slug}")
    def castle_update(slug: str, data: StructureIn):
        return _castle_call(get_rt().castle.update, slug, data.model_dump(exclude_none=True))

    @app.post("/api/castle/structures/{slug}/archive")
    def castle_archive(slug: str):
        return _castle_call(get_rt().castle.set_status, slug, "archived")

    @app.post("/api/castle/structures/{slug}/restore")
    def castle_restore(slug: str):
        return _castle_call(get_rt().castle.set_status, slug, "active")

    @app.delete("/api/castle/structures/{slug}")
    def castle_delete(slug: str):
        _castle_call(get_rt().castle.delete, slug)
        return {"ok": True}

    @app.post("/api/castle/structures/{slug}/move")
    def castle_move(slug: str, data: MoveIn):
        return _castle_call(get_rt().castle.move, slug, data.x, data.z, data.auto)

    @app.get("/api/castle/structures/{slug}/rooms/{room_id}")
    def castle_room(slug: str, room_id: str, shelf: Optional[str] = None, offset: int = Query(0, ge=0),
                    per_shelf: int = Query(40, ge=1, le=200)):
        return _castle_call(get_rt().castle.room, slug, room_id, per_shelf, shelf, offset)

    # -- dashboard ---------------------------------------------------------------
    @app.get("/api/activity")
    def activity(limit: int = Query(30, le=200)):
        return get_rt().index.activity(limit)

    @app.get("/api/dashboard")
    def dashboard():
        ix = get_rt().index
        q = ix.scalar
        live = "COALESCE(type,'') != 'system' AND archived = 0 AND (inbox_status IS NULL OR inbox_status='accepted')"
        total = q(f"SELECT count(*) FROM documents WHERE {live}")
        return {
            "metrics": {
                "documents": total,
                "active_projects": q("SELECT count(*) FROM documents WHERE type='project' AND status='active' AND archived=0"),
                "projects": q("SELECT count(*) FROM documents WHERE type='project' AND archived=0"),
                "inbox": q("SELECT count(*) FROM documents WHERE inbox_status='unprocessed'"),
                "in_review": q("SELECT count(*) FROM documents WHERE inbox_status='in_review'"),
                "links": q("SELECT count(*) FROM (SELECT DISTINCT src_path, target FROM links)"),
                "favorites": q("SELECT count(*) FROM documents WHERE favorite=1 AND archived=0"),
                "unverified": q(f"SELECT count(*) FROM documents WHERE {live} AND confidence IN ('unverified','inferred')"),
                "identity_aspects_covered": q("SELECT count(DISTINCT identity_aspect) FROM documents "
                                              "WHERE identity_aspect IS NOT NULL AND archived = 0"),
                "identity_aspects_total": len(IDENTITY_ASPECTS),
                "words": q(f"SELECT COALESCE(sum(word_count),0) FROM documents WHERE {live}"),
            },
            "by_type": ix._rows(f"SELECT type, count(*) AS n FROM documents WHERE {live} GROUP BY type ORDER BY n DESC"),
            "towers": _tower_counts(ix, live),
            "recent_imports": ix._rows(f"SELECT {LIST_COLUMNS} FROM documents WHERE source LIKE 'import:%' "
                                       f"AND archived=0 ORDER BY COALESCE(created,'') DESC, mtime_ns DESC LIMIT 5"),
            "pending_imports": sum(1 for _ in get_rt().importer.staging.glob("*/meta.json")),
            "continue": ix.recently_opened(8),
            "favorites": ix.list_docs(favorite=True, limit=8),
            "active_projects": ix.list_docs(type_="project", status="active", limit=6),
            "projects_to_review": ix.list_docs(type_="project", status="unknown", limit=6),
            "recent_modified": ix.list_docs(sort="modified", limit=8, exclude_inbox=True),
            "recent_created": ix.list_docs(sort="created", limit=8, exclude_inbox=True),
            "inbox": ix.list_docs(inbox_status="unprocessed", limit=6, exclude_system=False, sort="modified"),
            "activity": ix.activity(12),
            "is_empty": total == 0,
        }

    # -- import ---------------------------------------------------------------------
    @app.post("/api/import/preview")
    async def import_preview(files: list[UploadFile] = File(...)):
        imp = get_rt().importer
        out = []
        for f in files:
            name = f.filename or "file"
            if skipped_path(name):
                continue                       # .git, node_modules, hidden files of a folder/repository
            data = await f.read()
            try:
                if name.lower().endswith(".zip"):
                    out.extend(imp.stage_archive(name, data))
                else:
                    out.append({"ok": True, **imp.stage(name, data)})
            except ImportError_ as e:
                out.append({"ok": False, "filename": name, "error": str(e)})
        return out

    @app.get("/api/import/pending")
    def import_pending():
        return get_rt().importer.pending()

    @app.get("/api/import/formats")
    def import_formats():
        from .importer import ARCHIVE_EXT, SUPPORTED
        kinds: dict[str, list[str]] = {}
        for ext, kind in SUPPORTED.items():
            kinds.setdefault(kind, []).append(ext)
        return {"kinds": kinds, "archives": sorted(ARCHIVE_EXT), "accept": sorted(SUPPORTED) + sorted(ARCHIVE_EXT),
                "ocr": ocr_available()}

    @app.post("/api/import/{token}/classify")
    def import_classify(token: str, data: ClassifyIn):
        r = get_rt()
        meta = _call(r.importer.text_for, token)
        return ai_guarded(r.ops.classify_staged, meta, data.approved, data.override)

    @app.post("/api/import/commit")
    def import_commit(data: CommitIn):
        imp = get_rt().importer
        results = []
        for item in data.items:
            try:
                results.append(imp.commit(item))
            except (ImportError_, ValueError, StorageError) as e:
                results.append({"status": "error", "error": str(e), "token": item.token})
        return results

    @app.delete("/api/import/{token}")
    def import_discard(token: str):
        _call(get_rt().importer.discard, token)
        return {"ok": True}

    # -- onboarding ------------------------------------------------------------------
    @app.get("/api/onboarding")
    def onboarding():
        r = get_rt()
        return [{**c, "exists": bool(r.index.get_by_id(c["key"]))} for c in onboarding_candidates()]

    @app.post("/api/onboarding")
    def onboarding_apply(data: KeysIn):
        r = get_rt()
        created = []
        for key in data.keys:
            spec = onboarding_document(key)
            if not spec or r.index.get_by_id(key):
                continue
            rel, fm, body = spec
            with r.knowledge.lock:
                if r.vault.abs(rel).exists():
                    continue
                h = r.vault.write_doc(rel, fm, body)
                r.knowledge._log(key, "onboarding", fm["title"], "Bozza creata dall'onboarding", path=rel, new_hash=h)
                r.index.index_path(rel)
            created.append(key)
        return {"created": created}

    # -- intelligence layer (Phase 3) ---------------------------------------------
    app.include_router(build_ai_router(get_rt))
    # -- THE LIVING CASTLE: inhabitants, Council, boards, chronicles, garden, observatory ------
    app.include_router(build_residents_router(get_rt))

    # -- frontend ----------------------------------------------------------------
    if FRONTEND_DIST.exists():
        register_web_types()
        app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        def spa(full_path: str):
            if full_path.startswith("api/"):
                raise HTTPException(404)
            candidate = (FRONTEND_DIST / full_path).resolve()
            if full_path and candidate.is_file() and FRONTEND_DIST in candidate.parents:
                return FileResponse(candidate, headers=NO_CACHE)
            return FileResponse(FRONTEND_DIST / "index.html", media_type="text/html", headers=NO_CACHE)

    return app


app = create_app()
