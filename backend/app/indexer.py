"""Search and indexing engine (SQLite + FTS5).

The database is a *disposable cache* of the Markdown vault: it can be deleted
at any time and rebuilt with `rebuild()`. It lives in the per-device state
folder and must never be synchronized.
"""
from __future__ import annotations

import json
import re
import sqlite3
import threading
import time
from pathlib import PurePosixPath
from typing import Any, Optional

from .schema import SECTIONS
from .storage import Vault, is_conflict_file, is_internal, parse, sha, slugify

INDEX_VERSION = 4
WIKILINK_RE = re.compile(r"\[\[([^\]\|#]+)(?:#[^\]\|]*)?(?:\|([^\]]+))?\]\]")
HL_START, HL_END = "\u0002", "\u0003"

DDL = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS documents (
    path TEXT PRIMARY KEY,
    id TEXT NOT NULL,
    has_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    type TEXT, category TEXT, status TEXT, confidence TEXT, source TEXT,
    created TEXT, updated TEXT, event_date TEXT, identity_aspect TEXT,
    section TEXT, tags TEXT, frontmatter TEXT, body TEXT, excerpt TEXT,
    word_count INTEGER, mtime_ns INTEGER, size INTEGER, hash TEXT, parse_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_doc_id ON documents(id);
CREATE INDEX IF NOT EXISTS idx_doc_type ON documents(type);
CREATE INDEX IF NOT EXISTS idx_doc_section ON documents(section);
CREATE TABLE IF NOT EXISTS tags (path TEXT, tag TEXT);
CREATE INDEX IF NOT EXISTS idx_tags_tag ON tags(tag);
CREATE INDEX IF NOT EXISTS idx_tags_path ON tags(path);
CREATE TABLE IF NOT EXISTS links (src_path TEXT, target TEXT, rel TEXT, origin TEXT);
CREATE INDEX IF NOT EXISTS idx_links_src ON links(src_path);
CREATE INDEX IF NOT EXISTS idx_links_target ON links(target);
CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
    path UNINDEXED, title, tags, body, tokenize = 'unicode61 remove_diacritics 2'
);
"""

LIST_COLUMNS = ("path, id, has_id, title, type, category, status, confidence, source, created, "
                "updated, event_date, identity_aspect, section, tags, excerpt, word_count, parse_error")


def _excerpt(body: str, n: int = 220) -> str:
    body = WIKILINK_RE.sub(lambda m: (m.group(2) or m.group(1)).strip(), body)
    body = body.replace("→", "")
    text = re.sub(r"^#+\s.*$", "", body, flags=re.M)
    text = re.sub(r"[*_>`\[\]]", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:n] + ("…" if len(text) > n else "")


def _as_list(value: Any) -> list:
    if value is None:
        return []
    if isinstance(value, list):
        return value
    return [value]


class Index:
    def __init__(self, db_path, vault: Vault):
        self.vault = vault
        self.db_path = db_path
        self.lock = threading.RLock()
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(db_path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA synchronous=NORMAL")
        self.status: dict[str, Any] = {
            "state": "idle", "last_scan_at": None, "last_scan_ms": None,
            "last_changes": 0, "conflicts": [], "errors": [], "duplicate_ids": [],
        }
        self._ensure_schema()

    # -- schema ----------------------------------------------------------------
    def _ensure_schema(self) -> None:
        with self.lock:
            self.conn.executescript("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);")
            row = self.conn.execute("SELECT value FROM meta WHERE key='index_version'").fetchone()
            if not row or int(row[0]) != INDEX_VERSION:
                for t in ("documents", "tags", "links", "docs_fts"):
                    self.conn.execute(f"DROP TABLE IF EXISTS {t}")
            self.conn.executescript(DDL)
            self.conn.execute("INSERT OR REPLACE INTO meta VALUES ('index_version', ?)", (str(INDEX_VERSION),))
            self.conn.commit()

    def rebuild(self) -> dict:
        with self.lock:
            for t in ("documents", "tags", "links", "docs_fts"):
                self.conn.execute(f"DELETE FROM {t}")
            self.conn.commit()
        return self.scan()

    # -- indexing --------------------------------------------------------------
    def _index_file(self, rel: str, st) -> Optional[str]:
        raw = self.vault.read_bytes(rel)
        parsed = parse(raw.decode("utf-8", errors="replace"))
        fm = parsed.frontmatter
        section = PurePosixPath(rel).parts[0] if len(PurePosixPath(rel).parts) > 1 else ""
        if section not in SECTIONS:
            section = "OTHER"
        doc_id = str(fm.get("id") or "").strip()
        has_id = 1 if doc_id else 0
        if not doc_id:
            doc_id = slugify(rel[:-3].replace("/", "-"), 120)
        title = str(fm.get("title") or PurePosixPath(rel).stem.replace("-", " "))
        tags = [str(t) for t in _as_list(fm.get("tags")) if t is not None]
        body = parsed.body

        c = self.conn
        c.execute("DELETE FROM tags WHERE path=?", (rel,))
        c.execute("DELETE FROM links WHERE src_path=?", (rel,))
        c.execute("DELETE FROM docs_fts WHERE path=?", (rel,))
        c.execute(
            "INSERT OR REPLACE INTO documents VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (rel, doc_id, has_id, title, fm.get("type"), fm.get("category"),
             None if fm.get("status") is None else str(fm.get("status")),
             fm.get("confidence"), fm.get("source"),
             None if fm.get("created") is None else str(fm.get("created")),
             None if fm.get("updated") is None else str(fm.get("updated")),
             None if fm.get("event_date") is None else str(fm.get("event_date")),
             fm.get("identity_aspect"), section, json.dumps(tags, ensure_ascii=False),
             json.dumps(fm, ensure_ascii=False, default=str), body, _excerpt(body),
             len(body.split()), st.st_mtime_ns, st.st_size, sha(raw), parsed.error),
        )
        c.executemany("INSERT INTO tags VALUES (?,?)", [(rel, t.lower()) for t in tags])
        links: list[tuple] = []
        for r in _as_list(fm.get("related")):
            if isinstance(r, dict) and r.get("id"):
                links.append((rel, str(r["id"]), str(r.get("rel") or "related"), "frontmatter"))
            elif isinstance(r, str) and r.strip():
                links.append((rel, r.strip(), "related", "frontmatter"))
        for m in WIKILINK_RE.finditer(body):
            links.append((rel, m.group(1).strip(), "mentions", "wikilink"))
        c.executemany("INSERT INTO links VALUES (?,?,?,?)", links)
        c.execute("INSERT INTO docs_fts (path, title, tags, body) VALUES (?,?,?,?)",
                  (rel, title, " ".join(tags), body))
        return parsed.error

    def index_path(self, rel: str) -> None:
        """Index a single file immediately (used after the app writes)."""
        with self.lock:
            st = self.vault.abs(rel).stat()
            self._index_file(rel, st)
            self.conn.commit()

    def remove_path(self, rel: str) -> None:
        with self.lock:
            for sql in ("DELETE FROM documents WHERE path=?", "DELETE FROM tags WHERE path=?",
                        "DELETE FROM links WHERE src_path=?", "DELETE FROM docs_fts WHERE path=?"):
                self.conn.execute(sql, (rel,))
            self.conn.commit()

    def scan(self) -> dict:
        """Incremental scan: reindex new/changed files, drop deleted ones."""
        t0 = time.perf_counter()
        with self.lock:
            self.status["state"] = "indexing"
            known = {r["path"]: (r["mtime_ns"], r["size"]) for r in
                     self.conn.execute("SELECT path, mtime_ns, size FROM documents")}
            seen: set[str] = set()
            conflicts, errors = [], []
            changes = 0
            for rel, st in self.vault.iter_markdown():
                if is_internal(rel):
                    continue
                if is_conflict_file(rel):
                    conflicts.append({"path": rel, "mtime": st.st_mtime})
                    continue
                seen.add(rel)
                if known.get(rel) == (st.st_mtime_ns, st.st_size):
                    continue
                try:
                    err = self._index_file(rel, st)
                    changes += 1
                    if err:
                        errors.append({"path": rel, "error": err})
                except (OSError, UnicodeError) as e:
                    errors.append({"path": rel, "error": str(e)})
            for rel in set(known) - seen:
                for sql in ("DELETE FROM documents WHERE path=?", "DELETE FROM tags WHERE path=?",
                            "DELETE FROM links WHERE src_path=?", "DELETE FROM docs_fts WHERE path=?"):
                    self.conn.execute(sql, (rel,))
                changes += 1
            self.conn.commit()
            # Persisted parse errors from earlier scans
            errors_all = {e["path"]: e for e in errors}
            for r in self.conn.execute("SELECT path, parse_error FROM documents WHERE parse_error IS NOT NULL"):
                errors_all.setdefault(r["path"], {"path": r["path"], "error": r["parse_error"]})
            dups = [dict(r) for r in self.conn.execute(
                "SELECT id, group_concat(path, ' | ') AS paths FROM documents GROUP BY id HAVING count(*) > 1")]
            self.status.update({
                "state": "idle", "last_scan_at": time.time(),
                "last_scan_ms": round((time.perf_counter() - t0) * 1000, 1),
                "last_changes": changes, "conflicts": conflicts,
                "errors": list(errors_all.values()), "duplicate_ids": dups,
            })
            return dict(self.status)

    # -- queries ----------------------------------------------------------------
    def _rows(self, sql: str, params: tuple = ()) -> list[dict]:
        with self.lock:
            out = []
            for r in self.conn.execute(sql, params):
                d = dict(r)
                if "tags" in d and isinstance(d["tags"], str):
                    d["tags"] = json.loads(d["tags"])
                if "frontmatter" in d and isinstance(d["frontmatter"], str):
                    d["frontmatter"] = json.loads(d["frontmatter"])
                out.append(d)
            return out

    def get_by_id(self, doc_id: str) -> Optional[dict]:
        rows = self._rows("SELECT * FROM documents WHERE id=? ORDER BY path LIMIT 1", (doc_id,))
        return rows[0] if rows else None

    def list_docs(self, section=None, type_=None, status=None, tag=None, aspect=None,
                  sort="updated", limit=200, exclude_system=False) -> list[dict]:
        where, params = [], []
        if section:
            where.append("section=?"); params.append(section)
        if type_:
            types = type_.split(",")
            where.append(f"type IN ({','.join('?' * len(types))})"); params.extend(types)
        if status:
            sts = status.split(",")
            where.append(f"status IN ({','.join('?' * len(sts))})"); params.extend(sts)
        if tag:
            where.append("path IN (SELECT path FROM tags WHERE tag=?)"); params.append(tag.lower())
        if aspect:
            where.append("identity_aspect=?"); params.append(aspect)
        if exclude_system:
            where.append("COALESCE(type,'') != 'system'")
        order = {
            "updated": "COALESCE(updated, created, '') DESC, title",
            "created": "COALESCE(created, '') DESC, title",
            "title": "title COLLATE NOCASE",
            "event": "COALESCE(event_date, created, '') DESC, title",
        }.get(sort, "COALESCE(updated, created, '') DESC")
        sql = f"SELECT {LIST_COLUMNS} FROM documents"
        if where:
            sql += " WHERE " + " AND ".join(where)
        sql += f" ORDER BY {order} LIMIT ?"
        params.append(int(limit))
        return self._rows(sql, tuple(params))

    def resolve(self, target: str) -> Optional[dict]:
        rows = self._rows(f"SELECT {LIST_COLUMNS} FROM documents WHERE id=? LIMIT 1", (target,))
        if not rows:
            rows = self._rows(f"SELECT {LIST_COLUMNS} FROM documents WHERE title=? COLLATE NOCASE LIMIT 1", (target,))
        return rows[0] if rows else None

    def outgoing(self, path: str) -> list[dict]:
        out = []
        for link in self._rows("SELECT target, rel, origin FROM links WHERE src_path=?", (path,)):
            doc = self.resolve(link["target"])
            out.append({**link, "doc": doc})
        return out

    def backlinks(self, doc: dict) -> list[dict]:
        return self._rows(
            "SELECT d.path, d.id, d.title, d.type, d.section, group_concat(DISTINCT l.rel) AS rel "
            "FROM links l JOIN documents d ON d.path = l.src_path "
            "WHERE l.target=? OR l.target=? COLLATE NOCASE GROUP BY d.path ORDER BY d.title",
            (doc["id"], doc["title"]))

    def search(self, q: str, type_=None, section=None, limit=30) -> list[dict]:
        tokens = re.findall(r"\w+", q, flags=re.UNICODE)
        if not tokens:
            return []
        fts = " ".join(f'"{t}"*' for t in tokens)
        where, params = ["docs_fts MATCH ?"], [fts]
        if type_:
            where.append("d.type=?"); params.append(type_)
        if section:
            where.append("d.section=?"); params.append(section)
        sql = (
            f"SELECT d.path, d.id, d.title, d.type, d.section, d.category, d.status, d.confidence, "
            f"d.source, d.updated, d.created, d.tags, "
            f"snippet(docs_fts, 3, '{HL_START}', '{HL_END}', '…', 18) AS snippet, "
            f"bm25(docs_fts, 0, 8.0, 4.0, 1.0) AS score "
            f"FROM docs_fts JOIN documents d ON d.path = docs_fts.path "
            f"WHERE {' AND '.join(where)} ORDER BY score LIMIT ?"
        )
        params.append(int(limit))
        try:
            rows = self._rows(sql, tuple(params))
        except sqlite3.OperationalError:
            return []
        for r in rows:
            r["related_count"] = self._rows(
                "SELECT count(*) AS n FROM links WHERE src_path=?", (r["path"],))[0]["n"]
        return rows

    def scalar(self, sql: str, params: tuple = ()) -> Any:
        with self.lock:
            row = self.conn.execute(sql, params).fetchone()
            return row[0] if row else None
