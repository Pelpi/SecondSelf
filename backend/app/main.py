"""SECOND SELF — local FastAPI application.

Serves the REST API under /api and, when built, the React interface.
Binds to 127.0.0.1 by default: never exposed to the network.
"""
from __future__ import annotations

import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import __version__
from .config import Settings, load_settings
from .indexer import Index
from .knowledge import ConflictError, Knowledge, NotFound
from .schema import (GENERIC_STATUSES, IDENTITY_ASPECTS, PROJECT_STATUSES, SECTIONS, CaptureIn,
                     Confidence, DocumentIn, DocumentUpdate, KType)
from .storage import StorageError, Vault
from .vault_init import init_vault

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


class Runtime:
    """Holds the live components; built once at startup."""

    def __init__(self, settings: Settings):
        self.settings = settings
        self.vault = Vault(settings.vault_dir)
        self.created_on_init = init_vault(self.vault)
        self.index = Index(settings.index_db, self.vault)
        self.knowledge = Knowledge(self.vault, self.index, settings.device_name)
        self.started_at = time.time()
        self._stop = threading.Event()
        self._thread: Optional[threading.Thread] = None

    def start_watcher(self) -> None:
        """Poll the vault for external changes (Syncthing, other editors).

        Polling is deliberate: it is reliable on every OS and on network/synced
        folders, where filesystem notifications are often lost.
        """
        def loop():
            while not self._stop.wait(self.settings.scan_interval):
                try:
                    self.index.scan()
                except Exception as e:  # keep the watcher alive, surface the error
                    self.index.status["state"] = "error"
                    self.index.status["errors"] = [{"path": "", "error": f"Scansione fallita: {e}"}]

        self._thread = threading.Thread(target=loop, name="vault-watcher", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()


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
    rt.start_watcher()
    yield
    rt.stop()


def create_app(runtime: Optional[Runtime] = None) -> FastAPI:
    """`runtime` may be injected (tests); otherwise it is built at startup."""
    global rt
    if runtime is not None:
        rt = runtime
        app = FastAPI(title="SECOND SELF", version=__version__)
    else:
        app = FastAPI(title="SECOND SELF", version=__version__, lifespan=lifespan)

    # -- system ----------------------------------------------------------------
    @app.get("/api/status")
    def status():
        r = get_rt()
        s = r.index.status
        return {
            "version": __version__,
            "vault_dir": str(r.settings.vault_dir),
            "state_dir": str(r.settings.state_dir),
            "index_db": str(r.settings.index_db),
            "device_name": r.settings.device_name,
            "ai_mode": "local",
            "documents": r.index.scalar("SELECT count(*) FROM documents"),
            "index": {k: s[k] for k in ("state", "last_scan_at", "last_scan_ms", "last_changes")},
            "conflicts": s["conflicts"],
            "errors": s["errors"],
            "duplicate_ids": s["duplicate_ids"],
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
            "project_statuses": PROJECT_STATUSES,
            "generic_statuses": GENERIC_STATUSES,
            "identity_aspects": IDENTITY_ASPECTS,
        }

    # -- documents -------------------------------------------------------------
    @app.get("/api/documents")
    def list_documents(section: Optional[str] = None, type: Optional[str] = None,
                       status: Optional[str] = None, tag: Optional[str] = None,
                       aspect: Optional[str] = None, sort: str = "updated",
                       limit: int = Query(200, ge=1, le=20000), include_system: bool = False):
        return get_rt().index.list_docs(section, type, status, tag, aspect, sort, limit,
                                        exclude_system=not include_system)

    @app.get("/api/documents/{doc_id}")
    def get_document(doc_id: str):
        try:
            return get_rt().knowledge.get(doc_id)
        except NotFound:
            raise HTTPException(404, "Documento non trovato")

    @app.post("/api/documents", status_code=201)
    def create_document(data: DocumentIn):
        try:
            return get_rt().knowledge.create(data)
        except (ValueError, StorageError) as e:
            raise HTTPException(400, str(e))

    @app.put("/api/documents/{doc_id}")
    def update_document(doc_id: str, data: DocumentUpdate):
        try:
            return get_rt().knowledge.update(doc_id, data)
        except NotFound:
            raise HTTPException(404, "Documento non trovato")
        except ConflictError as e:
            return JSONResponse(status_code=409, content={
                "detail": str(e), "current_hash": e.current_hash, "saved_copy": e.saved_copy})

    @app.delete("/api/documents/{doc_id}")
    def trash_document(doc_id: str, reason: Optional[str] = None):
        try:
            return {"moved_to": get_rt().knowledge.trash(doc_id, reason)}
        except NotFound:
            raise HTTPException(404, "Documento non trovato")

    @app.get("/api/history")
    def snapshot(path: str):
        try:
            return get_rt().knowledge.read_snapshot(path)
        except (NotFound, FileNotFoundError, StorageError):
            raise HTTPException(404, "Versione non trovata")

    @app.post("/api/inbox/capture", status_code=201)
    def capture(data: CaptureIn):
        return get_rt().knowledge.capture(data)

    @app.get("/api/search")
    def search(q: str, type: Optional[str] = None, section: Optional[str] = None,
               limit: int = Query(30, le=200)):
        return get_rt().index.search(q, type, section, limit)

    @app.get("/api/tags")
    def tags():
        return get_rt().index._rows(
            "SELECT tag, count(*) AS n FROM tags GROUP BY tag ORDER BY n DESC, tag LIMIT 500")

    # -- dashboard ---------------------------------------------------------------
    @app.get("/api/dashboard")
    def dashboard():
        ix = get_rt().index
        q = ix.scalar
        not_sys = "COALESCE(type,'') != 'system'"
        aspects_covered = [r["identity_aspect"] for r in ix._rows(
            "SELECT DISTINCT identity_aspect FROM documents WHERE identity_aspect IS NOT NULL")]
        connections = ix._rows(
            "SELECT l.target, l.rel, d.id AS src_id, d.title AS src_title, d.updated "
            "FROM links l JOIN documents d ON d.path = l.src_path "
            f"WHERE {not_sys.replace('type', 'd.type')} "
            "ORDER BY COALESCE(d.updated, d.created, '') DESC LIMIT 40")
        recent_conn = []
        for c in connections:
            tgt = ix.resolve(c["target"])
            if tgt:
                recent_conn.append({"src_id": c["src_id"], "src_title": c["src_title"],
                                    "dst_id": tgt["id"], "dst_title": tgt["title"], "rel": c["rel"]})
            if len(recent_conn) >= 8:
                break
        return {
            "metrics": {
                "documents": q(f"SELECT count(*) FROM documents WHERE {not_sys}"),
                "active_projects": q("SELECT count(*) FROM documents WHERE type='project' AND status='active'"),
                "projects": q("SELECT count(*) FROM documents WHERE type='project'"),
                "ideas": q("SELECT count(*) FROM documents WHERE type='idea'"),
                "skills": q("SELECT count(*) FROM documents WHERE type='skill'"),
                "people": q("SELECT count(*) FROM documents WHERE type='person'"),
                "links": q("SELECT count(*) FROM (SELECT DISTINCT src_path, target FROM links)"),
                "inbox": q("SELECT count(*) FROM documents WHERE section='12_INBOX' AND "
                           f"{not_sys} AND COALESCE(status,'unprocessed')='unprocessed'"),
                "unverified": q("SELECT count(*) FROM documents WHERE confidence IN ('unverified','inferred')"),
                "identity_aspects_covered": len(aspects_covered),
                "identity_aspects_total": len(IDENTITY_ASPECTS),
                "words": q(f"SELECT COALESCE(sum(word_count),0) FROM documents WHERE {not_sys}"),
            },
            "active_projects": ix.list_docs(type_="project", status="active", limit=8),
            "projects_to_review": ix.list_docs(type_="project", status="unknown", limit=8),
            "recent": ix.list_docs(sort="updated", limit=10, exclude_system=True),
            "inbox": ix.list_docs(section="12_INBOX", status="unprocessed", limit=8, exclude_system=True),
            "goals": [g for g in ix.list_docs(type_="goal", sort="event", limit=20)
                      if g.get("status") not in ("completed", "abandoned")][:6],
            "recent_connections": recent_conn,
        }

    # -- frontend ----------------------------------------------------------------
    if FRONTEND_DIST.exists():
        app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        def spa(full_path: str):
            if full_path.startswith("api/"):
                raise HTTPException(404)
            candidate = (FRONTEND_DIST / full_path).resolve()
            if full_path and candidate.is_file() and FRONTEND_DIST in candidate.parents:
                return FileResponse(candidate)
            return FileResponse(FRONTEND_DIST / "index.html")

    return app


app = create_app()
