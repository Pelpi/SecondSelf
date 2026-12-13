"""Per-device AI storage: database, settings and secrets.

Everything lives in the STATE folder (never synchronised):

* ai.db        — chunks, embeddings, memory/relation candidates, Librarian
                 conversations and the AI activity log. Chunks and embeddings are
                 a rebuildable cache of the vault. Candidates are proposals: losing
                 them only means running the extraction again.
* ai.json      — non-secret AI settings (providers, models, mode, task routing).
* secrets.json — API keys (0600), unless the OS keyring is available.

Approved memories and relationships are written to the Markdown vault, which
remains the canonical, recoverable record.
"""
from __future__ import annotations

import json
import os
import secrets as _secrets
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

AI_DB_VERSION = 1

DDL = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS chunks (
    chunk_id TEXT PRIMARY KEY,          -- doc_id#ordinal
    doc_id TEXT NOT NULL, path TEXT NOT NULL, doc_hash TEXT NOT NULL,
    ordinal INTEGER NOT NULL, heading TEXT, text TEXT NOT NULL, context TEXT NOT NULL,
    chash TEXT NOT NULL, start_line INTEGER, end_line INTEGER
);
CREATE INDEX IF NOT EXISTS idx_chunks_doc ON chunks(doc_id);
CREATE INDEX IF NOT EXISTS idx_chunks_path ON chunks(path);
CREATE INDEX IF NOT EXISTS idx_chunks_chash ON chunks(chash);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
    chunk_id UNINDEXED, heading, text, tokenize = 'unicode61 remove_diacritics 2'
);
CREATE TABLE IF NOT EXISTS vectors (
    chash TEXT NOT NULL, embedder TEXT NOT NULL, dim INTEGER NOT NULL, vec BLOB NOT NULL,
    PRIMARY KEY (chash, embedder)
);
CREATE TABLE IF NOT EXISTS candidates (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL,     -- memory | relation | organize
    status TEXT NOT NULL,                        -- pending | accepted | rejected | merged
    created TEXT NOT NULL, updated TEXT NOT NULL,
    fingerprint TEXT, data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cand_kind ON candidates(kind, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cand_fp ON candidates(kind, fingerprint);
CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL,
    data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, operation TEXT NOT NULL,
    provider TEXT, model TEXT, external INTEGER NOT NULL DEFAULT 0,
    sources TEXT, affected TEXT, outcome TEXT, detail TEXT, ref TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit(at);
"""


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def new_token(prefix: str) -> str:
    return f"{prefix}_{int(time.time())}_{_secrets.token_hex(4)}"


class AIStore:
    def __init__(self, db_path: Path):
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self.path = db_path
        self.lock = threading.RLock()
        self.conn = sqlite3.connect(str(db_path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL")
        with self.lock:
            self.conn.executescript(DDL)
            self.conn.execute("INSERT OR IGNORE INTO meta VALUES ('version', ?)", (str(AI_DB_VERSION),))
            self.conn.commit()

    # -- generic helpers -------------------------------------------------------
    def rows(self, sql: str, params: tuple = ()) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.conn.execute(sql, params).fetchall()]

    def one(self, sql: str, params: tuple = ()) -> Optional[dict]:
        with self.lock:
            r = self.conn.execute(sql, params).fetchone()
            return dict(r) if r else None

    def execute(self, sql: str, params: tuple = ()) -> None:
        with self.lock:
            self.conn.execute(sql, params)
            self.conn.commit()

    def meta_get(self, key: str) -> Optional[str]:
        r = self.one("SELECT value FROM meta WHERE key=?", (key,))
        return r["value"] if r else None

    def meta_set(self, key: str, value: str) -> None:
        self.execute("INSERT OR REPLACE INTO meta VALUES (?, ?)", (key, value))

    # -- candidates ------------------------------------------------------------
    def add_candidate(self, kind: str, data: dict, fingerprint: Optional[str] = None) -> Optional[dict]:
        """Insert a proposal; returns None if an identical one (same fingerprint) already exists."""
        cid = new_token(kind[:3])
        t = now_iso()
        with self.lock:
            try:
                self.conn.execute(
                    "INSERT INTO candidates (id, kind, status, created, updated, fingerprint, data) VALUES (?,?,?,?,?,?,?)",
                    (cid, kind, "pending", t, t, fingerprint, json.dumps(data, ensure_ascii=False)))
                self.conn.commit()
            except sqlite3.IntegrityError:
                return None
        return self.candidate(cid)

    def candidate(self, cid: str) -> Optional[dict]:
        r = self.one("SELECT * FROM candidates WHERE id=?", (cid,))
        if r:
            r["data"] = json.loads(r["data"])
        return r

    def candidates(self, kind: str, status: Optional[str] = "pending", limit: int = 500) -> list[dict]:
        if status:
            rs = self.rows("SELECT * FROM candidates WHERE kind=? AND status=? ORDER BY created DESC LIMIT ?",
                           (kind, status, limit))
        else:
            rs = self.rows("SELECT * FROM candidates WHERE kind=? ORDER BY created DESC LIMIT ?", (kind, limit))
        for r in rs:
            r["data"] = json.loads(r["data"])
        return rs

    def update_candidate(self, cid: str, status: Optional[str] = None, data: Optional[dict] = None) -> None:
        cur = self.candidate(cid)
        if not cur:
            raise KeyError(cid)
        self.execute("UPDATE candidates SET status=?, data=?, updated=? WHERE id=?",
                     (status or cur["status"], json.dumps(data if data is not None else cur["data"], ensure_ascii=False),
                      now_iso(), cid))

    # -- audit log -------------------------------------------------------------
    def audit(self, operation: str, provider: Optional[str] = None, model: Optional[str] = None,
              external: bool = False, sources: Optional[list] = None, affected: Optional[list] = None,
              outcome: str = "ok", detail: str = "", ref: Optional[str] = None) -> int:
        """Record an AI operation. Never pass prompts, document text or keys here:
        `sources`/`affected` are document ids, `detail` a short technical note."""
        with self.lock:
            cur = self.conn.execute(
                "INSERT INTO audit (at, operation, provider, model, external, sources, affected, outcome, detail, ref) "
                "VALUES (?,?,?,?,?,?,?,?,?,?)",
                (now_iso(), operation, provider, model, int(bool(external)),
                 json.dumps(sources or []), json.dumps(affected or []), outcome, detail[:300], ref))
            self.conn.commit()
            return int(cur.lastrowid)

    def set_audit_outcome(self, ref: str, outcome: str) -> None:
        self.execute("UPDATE audit SET outcome=? WHERE ref=?", (outcome, ref))

    def audit_list(self, limit: int = 200) -> list[dict]:
        rs = self.rows("SELECT * FROM audit ORDER BY id DESC LIMIT ?", (limit,))
        for r in rs:
            r["sources"] = json.loads(r["sources"] or "[]")
            r["affected"] = json.loads(r["affected"] or "[]")
            r["external"] = bool(r["external"])
        return rs

    def audit_clear(self) -> None:
        self.execute("DELETE FROM audit")

    # -- Librarian conversations ----------------------------------------------
    def chat_list(self) -> list[dict]:
        return self.rows("SELECT id, title, created, updated FROM chats ORDER BY updated DESC")

    def chat_get(self, cid: str) -> Optional[dict]:
        r = self.one("SELECT * FROM chats WHERE id=?", (cid,))
        if r:
            r.update(json.loads(r.pop("data")))
        return r

    def chat_save(self, chat: dict) -> None:
        data = {k: v for k, v in chat.items() if k not in ("id", "title", "created", "updated")}
        self.execute("INSERT OR REPLACE INTO chats (id, title, created, updated, data) VALUES (?,?,?,?,?)",
                     (chat["id"], chat["title"], chat["created"], now_iso(), json.dumps(data, ensure_ascii=False)))

    def chat_delete(self, cid: str) -> None:
        self.execute("DELETE FROM chats WHERE id=?", (cid,))


# ---------------------------------------------------------------------------
# Settings (non-secret)
# ---------------------------------------------------------------------------
DEFAULT_CONFIG: dict[str, Any] = {
    "mode": "local",                 # local | assisted | connected
    "providers": [],                 # [{id, kind, label, base_url, models: [..], enabled}]
    "tasks": {                       # task -> {"provider": id, "model": name}
        "chat": None, "fast": None, "advanced": None, "embedding": None, "local": None,
    },
    "embedder": "builtin",           # "builtin" or "<provider_id>:<model>"
    "excluded_sections": [],         # never sent to an external provider
    "connected_max_sources": 12,     # data-scope cap per operation in connected mode
    "maintenance_ai": False,         # AI checks in Library Maintenance (never scheduled)
    "protect_personal_tower": True,  # Torre Personale never sent to an external provider
    "generation": {                  # local generation parameters (Ollama); None = model default
        # initial values tuned for qwen3.5:4b on an RTX 3060 12 GB (see docs/SELF_CASTLE.md)
        "temperature": 0.3, "num_ctx": 4096, "num_predict": 1024, "keep_alive": "5m",
        "think": False, "max_concurrency": 1,
    },
}


class AIConfig:
    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.RLock()
        self.data = json.loads(json.dumps(DEFAULT_CONFIG))
        if path.exists():
            try:
                stored = json.loads(path.read_text(encoding="utf-8"))
                for k, v in stored.items():
                    if k in self.data:
                        self.data[k] = v
                self._migrate_generation()
            except (OSError, json.JSONDecodeError):
                pass

    # the first release stored "all model defaults"; nobody had chosen those values
    _OLD_GENERATION = {"temperature": None, "num_ctx": None, "keep_alive": None, "max_concurrency": 1}

    def _migrate_generation(self) -> None:
        g = self.data.get("generation")
        if not isinstance(g, dict) or g == self._OLD_GENERATION:
            self.data["generation"] = dict(DEFAULT_CONFIG["generation"])
            return
        for k in ("num_predict", "think"):        # keys added later: give them their default
            g.setdefault(k, DEFAULT_CONFIG["generation"][k])

    def save(self) -> None:
        with self.lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.data, indent=2, ensure_ascii=False), encoding="utf-8")
            os.replace(tmp, self.path)

    def provider(self, pid: str) -> Optional[dict]:
        return next((p for p in self.data["providers"] if p["id"] == pid), None)


# ---------------------------------------------------------------------------
# Secrets
# ---------------------------------------------------------------------------
class SecretStore:
    """API keys, per provider id.

    Uses the OS keyring when the optional `keyring` package is installed and has a
    usable backend; otherwise a JSON file in the STATE folder with 0600 permissions.
    Keys are never returned by the HTTP API: only `has(pid)`.
    """

    SERVICE = "second-self"

    def __init__(self, state_dir: Path):
        self.file = state_dir / "secrets.json"
        self.backend = "file"
        self._kr = None
        if os.environ.get("SECOND_SELF_NO_KEYRING") != "1":
            try:
                import keyring  # type: ignore
                from keyring.backends import fail  # type: ignore
                if not isinstance(keyring.get_keyring(), fail.Keyring):
                    self._kr = keyring
                    self.backend = "keyring"
            except Exception:
                self._kr = None

    def _read(self) -> dict:
        try:
            return json.loads(self.file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}

    def _write(self, data: dict) -> None:
        self.file.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.file.with_suffix(".tmp")
        fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.replace(tmp, self.file)
        try:
            os.chmod(self.file, 0o600)
        except OSError:
            pass

    def set(self, pid: str, key: str) -> None:
        if self._kr:
            self._kr.set_password(self.SERVICE, pid, key)
            return
        data = self._read()
        data[pid] = key
        self._write(data)

    def get(self, pid: str) -> Optional[str]:
        if self._kr:
            try:
                return self._kr.get_password(self.SERVICE, pid)
            except Exception:
                return None
        return self._read().get(pid)

    def has(self, pid: str) -> bool:
        return bool(self.get(pid))

    def delete(self, pid: str) -> None:
        if self._kr:
            try:
                self._kr.delete_password(self.SERVICE, pid)
            except Exception:
                pass
            return
        data = self._read()
        if pid in data:
            del data[pid]
            self._write(data)
