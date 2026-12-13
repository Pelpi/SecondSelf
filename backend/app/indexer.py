"""Search and indexing engine (SQLite + FTS5).

The database is a *disposable cache* of the Markdown vault: it can be deleted
at any time and rebuilt with `rebuild()`. It lives in the per-device state
folder and must never be synchronized. The only device-local data it holds
that is not derived from the vault is the "recently opened" list (`access`).
"""
from __future__ import annotations

import json
import re
import sqlite3
import threading
import time
from pathlib import PurePosixPath
from typing import Any, Optional

from .schema import INBOX_STATUSES, SECTIONS, TYPE_LABELS_IT
from .towers import classify as classify_tower
from .storage import Vault, is_conflict_file, is_internal, parse, sha, slugify

INDEX_VERSION = 7
WIKILINK_RE = re.compile(r"\[\[([^\]\|#]+)(?:#[^\]\|]*)?(?:\|([^\]]+))?\]\]")
TASK_RE = re.compile(r"^\s*[-*+]\s+\[( |x|X)\]\s+(.+?)\s*$")
HEADING_RE = re.compile(r"^(#{1,6})\s+(.*)$")
HL_START, HL_END = "\u0002", "\u0003"
HISTORY_DIR = "00_SYSTEM/_history"
DOC_TABLES = ("documents", "tags", "links", "docs_fts", "activity")

DDL = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS documents (
    path TEXT PRIMARY KEY,
    id TEXT NOT NULL,
    has_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    type TEXT, category TEXT, status TEXT, confidence TEXT, source TEXT,
    created TEXT, updated TEXT, event_date TEXT, identity_aspect TEXT,
    priority TEXT, start_date TEXT, target_date TEXT,
    favorite INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0,
    inbox_status TEXT, source_hash TEXT,
    tasks_total INTEGER, tasks_done INTEGER, progress INTEGER,
    section TEXT, tags TEXT, excerpt TEXT, frontmatter TEXT, body TEXT,
    word_count INTEGER, mtime_ns INTEGER, size INTEGER, hash TEXT, parse_error TEXT,
    tower TEXT, tower_origin TEXT
);
CREATE INDEX IF NOT EXISTS idx_doc_tower ON documents(tower);
CREATE INDEX IF NOT EXISTS idx_doc_id ON documents(id);
CREATE INDEX IF NOT EXISTS idx_doc_type ON documents(type);
CREATE INDEX IF NOT EXISTS idx_doc_section ON documents(section);
CREATE INDEX IF NOT EXISTS idx_doc_updated ON documents(updated);
CREATE INDEX IF NOT EXISTS idx_doc_inbox ON documents(inbox_status);
CREATE INDEX IF NOT EXISTS idx_doc_hash ON documents(source_hash);
CREATE TABLE IF NOT EXISTS tags (path TEXT, tag TEXT);
CREATE INDEX IF NOT EXISTS idx_tags_tag ON tags(tag);
CREATE INDEX IF NOT EXISTS idx_tags_path ON tags(path);
CREATE TABLE IF NOT EXISTS links (src_path TEXT, target TEXT, rel TEXT, origin TEXT);
CREATE INDEX IF NOT EXISTS idx_links_src ON links(src_path);
CREATE INDEX IF NOT EXISTS idx_links_target ON links(target);
CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
    path UNINDEXED, title, tags, meta, body, tokenize = 'unicode61 remove_diacritics 2'
);
CREATE TABLE IF NOT EXISTS activity (
    key TEXT PRIMARY KEY, doc_id TEXT, at TEXT, device TEXT, action TEXT, reason TEXT, title TEXT
);
CREATE INDEX IF NOT EXISTS idx_activity_at ON activity(at);
CREATE TABLE IF NOT EXISTS access (doc_id TEXT PRIMARY KEY, at REAL NOT NULL);
"""

INSERT_COLUMNS = (
    "path", "id", "has_id", "title", "type", "category", "status", "confidence", "source",
    "created", "updated", "event_date", "identity_aspect", "priority", "start_date", "target_date",
    "favorite", "archived", "inbox_status", "source_hash", "tasks_total", "tasks_done", "progress",
    "section", "tags", "excerpt", "frontmatter", "body", "word_count", "mtime_ns", "size", "hash",
    "parse_error", "tower", "tower_origin",
)
LIST_FIELDS = [c for c in INSERT_COLUMNS if c not in ("frontmatter", "body", "size", "hash", "source_hash")]
LIST_COLUMNS = ", ".join(LIST_FIELDS)
LIST_COLUMNS_D = ", ".join(f"d.{c}" for c in LIST_FIELDS)

SORTS = {
    "updated": "COALESCE(updated, created, '') DESC, mtime_ns DESC, title",
    "created": "COALESCE(created, '') DESC, title",
    "title": "title COLLATE NOCASE",
    "type": "type, title COLLATE NOCASE",
    "event": "COALESCE(event_date, created, '') DESC, title",
    "target": "CASE WHEN target_date IS NULL THEN 1 ELSE 0 END, target_date, title",
    "modified": "mtime_ns DESC",
}
FILTER_COLUMNS = ("section", "type", "status", "inbox_status", "category", "identity_aspect",
                  "favorite", "archived", "created", "updated", "path", "tower")


def _excerpt(body: str, n: int = 220) -> str:
    body = WIKILINK_RE.sub(lambda m: (m.group(2) or m.group(1)).strip(), body)
    body = body.replace("→", "")
    body = body.split("\n## Fonte\n")[0]                                  # import footer
    text = re.sub(r"^#+\s.*$", "", body, flags=re.M)
    text = re.sub(r"^\s*\|.*\|\s*$", "", text, flags=re.M)                   # tables
    text = re.sub(r"^\s*```.*$", "", text, flags=re.M)                      # code fences
    text = re.sub(r"^\s*[-*+]\s+\[[ xX]\]\s*", "", text, flags=re.M)        # checklists
    text = re.sub(r"^\s*[-*+]\s+", "", text, flags=re.M)                    # bullets
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text)                   # links keep their label
    text = re.sub(r"(?<!\w)[*_>`\[\]]|[*_`](?!\w)", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:n] + ("…" if len(text) > n else "")


def _as_list(value: Any) -> list:
    if value is None:
        return []
    if isinstance(value, list):
        return value
    return [value]


def _s(v: Any) -> Optional[str]:
    return None if v is None or v == "" else str(v)


def _truthy(v: Any) -> int:
    return 1 if v is True or str(v).lower() in ("true", "yes", "1", "si", "sì") else 0


def parse_tasks(body: str) -> list[dict]:
    """Checklist items of a Markdown body. Items under a heading containing
    'milestone' are milestones. `line` is the 0-based line index in the body."""
    tasks, heading = [], ""
    for i, line in enumerate(body.splitlines()):
        h = HEADING_RE.match(line)
        if h:
            heading = h.group(2).strip()
            continue
        m = TASK_RE.match(line)
        if m:
            tasks.append({"line": i, "done": m.group(1).lower() == "x", "text": m.group(2),
                          "section": heading, "milestone": "milestone" in heading.lower()})
    return tasks


def inbox_status_of(fm: dict, section: str) -> Optional[str]:
    st = fm.get("inbox_status")
    if st in INBOX_STATUSES:
        return st
    # Phase 1 captures used `status` inside 12_INBOX
    if section == "12_INBOX" and str(fm.get("type") or "note").lower() == "note":
        old = fm.get("status")
        if old == "processed":
            return "accepted"
        if old in INBOX_STATUSES:
            return old
        return "unprocessed"
    return None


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
        self.tower_rules = None          # set by the castle: callable returning its rules
        self._ensure_schema()

    def _tower_rules(self):
        try:
            return self.tower_rules() if self.tower_rules else None
        except Exception:                # a broken castle file must never stop indexing
            return None

    def retower(self, signature: str) -> int:
        """Recompute every document's building after the castle's rules changed.

        Only the derived columns `tower`/`tower_origin` change; no file is touched."""
        with self.lock:
            row = self.conn.execute("SELECT value FROM meta WHERE key='castle_sig'").fetchone()
            if row and row[0] == signature:
                return 0
            rules = self._tower_rules()
            changed = 0
            for r in self.conn.execute("SELECT path, frontmatter, section, title, tags, type, tower FROM documents").fetchall():
                try:
                    fm = r["frontmatter"] if not isinstance(r["frontmatter"], str) else json.loads(r["frontmatter"] or "{}")
                    tags = r["tags"] if not isinstance(r["tags"], str) else json.loads(r["tags"] or "[]")
                except ValueError:
                    continue
                tower, origin = classify_tower(fm if isinstance(fm, dict) else {}, r["section"], r["title"], tags,
                                               r["type"], rules)
                self.conn.execute("UPDATE documents SET tower=?, tower_origin=? WHERE path=?", (tower, origin, r["path"]))
                changed += tower != r["tower"]
            self.conn.execute("INSERT OR REPLACE INTO meta VALUES ('castle_sig', ?)", (signature,))
            self.conn.commit()
            return changed

    # -- schema ----------------------------------------------------------------
    def _ensure_schema(self) -> None:
        with self.lock:
            self.conn.executescript("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);")
            row = self.conn.execute("SELECT value FROM meta WHERE key='index_version'").fetchone()
            if not row or int(row[0]) != INDEX_VERSION:
                for t in DOC_TABLES:
                    self.conn.execute(f"DROP TABLE IF EXISTS {t}")
            self.conn.executescript(DDL)
            self.conn.execute("INSERT OR REPLACE INTO meta VALUES ('index_version', ?)", (str(INDEX_VERSION),))
            self.conn.commit()

    def rebuild(self) -> dict:
        with self.lock:
            for t in DOC_TABLES:
                self.conn.execute(f"DELETE FROM {t}")
            self.conn.commit()
        return self.scan()

    # -- indexing --------------------------------------------------------------
    def _delete_rows(self, rel: str) -> None:
        for sql in ("DELETE FROM documents WHERE path=?", "DELETE FROM tags WHERE path=?",
                    "DELETE FROM links WHERE src_path=?", "DELETE FROM docs_fts WHERE path=?"):
            self.conn.execute(sql, (rel,))

    def _index_file(self, rel: str, st) -> Optional[str]:
        raw = self.vault.read_bytes(rel)
        parsed = parse(raw.decode("utf-8", errors="replace"))
        fm = parsed.frontmatter
        parts = PurePosixPath(rel).parts
        section = parts[0] if len(parts) > 1 and parts[0] in SECTIONS else "OTHER"
        doc_id = str(fm.get("id") or "").strip()
        has_id = 1 if doc_id else 0
        if not doc_id:
            doc_id = slugify(rel[:-3].replace("/", "-"), 120)
        title = str(fm.get("title") or PurePosixPath(rel).stem.replace("-", " "))
        type_ = _s(fm.get("type"))
        type_ = type_.lower() if type_ else None
        tags = [str(t) for t in _as_list(fm.get("tags")) if t is not None]
        body = parsed.body
        tasks = parse_tasks(body)
        done = sum(1 for t in tasks if t["done"])
        progress = fm.get("progress")
        if not isinstance(progress, int) or isinstance(progress, bool):
            progress = round(100 * done / len(tasks)) if tasks else None
        status = _s(fm.get("status"))
        if type_ == "project" and status == "planned":
            status = "planning"

        tower, tower_origin = classify_tower(fm, section, title, tags, type_, self._tower_rules())
        values = {
            "tower": tower, "tower_origin": tower_origin,
            "path": rel, "id": doc_id, "has_id": has_id, "title": title, "type": type_,
            "category": _s(fm.get("category")), "status": status, "confidence": _s(fm.get("confidence")),
            "source": _s(fm.get("source")), "created": _s(fm.get("created")), "updated": _s(fm.get("updated")),
            "event_date": _s(fm.get("event_date")), "identity_aspect": _s(fm.get("identity_aspect")),
            "priority": _s(fm.get("priority")), "start_date": _s(fm.get("start_date")),
            "target_date": _s(fm.get("target_date")), "favorite": _truthy(fm.get("favorite")),
            "archived": _truthy(fm.get("archived")), "inbox_status": inbox_status_of(fm, section),
            "source_hash": _s(fm.get("source_hash")), "tasks_total": len(tasks), "tasks_done": done,
            "progress": progress, "section": section, "tags": json.dumps(tags, ensure_ascii=False),
            "excerpt": _excerpt(body), "frontmatter": json.dumps(fm, ensure_ascii=False, default=str),
            "body": body, "word_count": len(body.split()), "mtime_ns": st.st_mtime_ns, "size": st.st_size,
            "hash": sha(raw), "parse_error": parsed.error,
        }
        c = self.conn
        self._delete_rows(rel)
        c.execute(f"INSERT INTO documents ({', '.join(INSERT_COLUMNS)}) VALUES ({','.join('?' * len(INSERT_COLUMNS))})",
                  tuple(values[k] for k in INSERT_COLUMNS))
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
        meta = " ".join(filter(None, [
            type_, TYPE_LABELS_IT.get(type_ or "", ""), _s(fm.get("category")), status,
            _s(fm.get("source")), _s(fm.get("identity_aspect")), _s(fm.get("objective")),
            " ".join(str(a) for a in _as_list(fm.get("aliases"))),
        ]))
        c.execute("INSERT INTO docs_fts (path, title, tags, meta, body) VALUES (?,?,?,?,?)",
                  (rel, title, " ".join(tags), meta, body))
        return parsed.error

    def index_path(self, rel: str) -> None:
        """Index a single file immediately (used after the app writes)."""
        with self.lock:
            st = self.vault.abs(rel).stat()
            self._index_file(rel, st)
            self._scan_activity()
            self.conn.commit()

    def remove_path(self, rel: str) -> None:
        with self.lock:
            self._delete_rows(rel)
            self._scan_activity()
            self.conn.commit()

    def _scan_activity(self) -> None:
        """Index the activity entries (JSON sidecars of _history, synced between devices)."""
        root = self.vault.abs(HISTORY_DIR)
        if not root.exists():
            return
        known = {r[0] for r in self.conn.execute("SELECT key FROM activity")}
        rows = []
        for p in root.glob("*/*.json"):
            key = self.vault.rel(p)
            if key in known:
                continue
            try:
                info = json.loads(p.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            rows.append((key, info.get("doc_id") or p.parent.name, str(info.get("saved_at", "")),
                         info.get("device"), info.get("action"), info.get("reason"), info.get("title")))
        if rows:
            self.conn.executemany("INSERT OR REPLACE INTO activity VALUES (?,?,?,?,?,?,?)", rows)

    def scan(self) -> dict:
        """Incremental reconciliation: reindex new/changed files, drop deleted/renamed ones."""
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
                self._delete_rows(rel)
                changes += 1
            self._scan_activity()
            self.conn.commit()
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

    # -- generic helpers ----------------------------------------------------------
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

    def scalar(self, sql: str, params: tuple = ()) -> Any:
        with self.lock:
            row = self.conn.execute(sql, params).fetchone()
            return row[0] if row else None

    # -- documents ------------------------------------------------------------------
    def get_by_id(self, doc_id: str) -> Optional[dict]:
        rows = self._rows("SELECT * FROM documents WHERE id=? ORDER BY path LIMIT 1", (doc_id,))
        return rows[0] if rows else None

    def find_by_source_hash(self, h: str) -> Optional[dict]:
        rows = self._rows(f"SELECT {LIST_COLUMNS} FROM documents WHERE source_hash=? LIMIT 1", (h,))
        return rows[0] if rows else None

    @staticmethod
    def _in(col: str, values: list, where: list, params: list) -> None:
        values = [v for v in values if v]
        if values:
            where.append(f"{col} IN ({','.join('?' * len(values))})")
            params.extend(values)

    def _where(self, f: dict, alias: str = "") -> tuple[str, list]:
        """Build a WHERE clause from library filters. `alias` qualifies columns (e.g. 'd.')."""
        a = alias
        where, params = [], []
        split = lambda v: [x for x in v.split(",") if x] if isinstance(v, str) else list(v or [])  # noqa: E731
        if f.get("section"):
            where.append(f"{a}section=?"); params.append(f["section"])
        self._in(f"{a}type", split(f.get("type")), where, params)
        self._in(f"{a}status", split(f.get("status")), where, params)
        self._in(f"{a}inbox_status", split(f.get("inbox_status")), where, params)
        self._in(f"{a}confidence", split(f.get("confidence")), where, params)
        self._in(f"{a}tower", split(f.get("tower")), where, params)
        if f.get("category"):
            where.append(f"{a}category=? COLLATE NOCASE"); params.append(f["category"])
        for tag in split(f.get("tag")):  # every selected tag must be present
            where.append(f"{a}path IN (SELECT path FROM tags WHERE tag=?)"); params.append(tag.lower())
        if f.get("aspect"):
            where.append(f"{a}identity_aspect=?"); params.append(f["aspect"])
        if f.get("favorite"):
            where.append(f"{a}favorite=1")
        archived = f.get("archived", "exclude")
        if archived == "exclude":
            where.append(f"{a}archived=0")
        elif archived == "only":
            where.append(f"{a}archived=1")
        if f.get("exclude_system", True):
            where.append(f"COALESCE({a}type,'') != 'system'")
        if f.get("exclude_inbox"):
            where.append(f"{a}inbox_status IS NULL OR {a}inbox_status = 'accepted'")
        date_field = f"{a}created" if f.get("date_field") == "created" else f"{a}updated"
        if f.get("date_from"):
            where.append(f"{date_field} >= ?"); params.append(f["date_from"])
        if f.get("date_to"):
            where.append(f"{date_field} < date(?, '+1 day')"); params.append(f["date_to"])
        return (" WHERE " + " AND ".join(f"({w})" for w in where)) if where else "", params

    def query_docs(self, sort: str = "updated", limit: int = 200, offset: int = 0, **f) -> tuple[list[dict], int]:
        where, params = self._where(f)
        total = self.scalar(f"SELECT count(*) FROM documents{where}", tuple(params))
        order = SORTS.get(sort, SORTS["updated"])
        items = self._rows(f"SELECT {LIST_COLUMNS} FROM documents{where} ORDER BY {order} LIMIT ? OFFSET ?",
                           tuple(params) + (int(limit), int(offset)))
        return items, total

    def list_docs(self, section=None, type_=None, status=None, tag=None, aspect=None,
                  sort="updated", limit=200, exclude_system=True, **f) -> list[dict]:
        return self.query_docs(sort=sort, limit=limit, section=section, type=type_, status=status,
                               tag=tag, aspect=aspect, exclude_system=exclude_system, **f)[0]

    def facets(self, **f) -> dict:
        """Counts by type / category / tag for the documents matching `f`."""
        where, params = self._where(f)
        p = tuple(params)
        return {
            "types": self._rows(f"SELECT type AS key, count(*) AS n FROM documents{where} "
                                f"GROUP BY type ORDER BY n DESC", p),
            "categories": self._rows(f"SELECT category AS key, count(*) AS n FROM documents{where} "
                                     f"GROUP BY lower(category) ORDER BY n DESC", p),
            "tags": self._rows(f"SELECT t.tag AS key, count(*) AS n FROM tags t WHERE t.path IN "
                               f"(SELECT path FROM documents{where}) GROUP BY t.tag ORDER BY n DESC, t.tag LIMIT 300", p),
            "towers": self._rows(f"SELECT tower AS key, count(*) AS n FROM documents{where} "
                                 f"GROUP BY tower ORDER BY n DESC", p),
            "confidences": self._rows(f"SELECT confidence AS key, count(*) AS n FROM documents{where} "
                                      f"GROUP BY confidence ORDER BY n DESC", p),
        }

    # -- links ----------------------------------------------------------------------
    def resolve(self, target: str) -> Optional[dict]:
        rows = self._rows(f"SELECT {LIST_COLUMNS} FROM documents WHERE id=? LIMIT 1", (target,))
        if not rows:
            rows = self._rows(f"SELECT {LIST_COLUMNS} FROM documents WHERE title=? COLLATE NOCASE LIMIT 1", (target,))
        return rows[0] if rows else None

    def outgoing(self, path: str) -> list[dict]:
        return [{**link, "doc": self.resolve(link["target"])}
                for link in self._rows("SELECT target, rel, origin FROM links WHERE src_path=?", (path,))]

    def backlinks(self, doc: dict) -> list[dict]:
        return self._rows(
            "SELECT d.path, d.id, d.title, d.type, d.section, d.archived, group_concat(DISTINCT l.rel) AS rel "
            "FROM links l JOIN documents d ON d.path = l.src_path "
            "WHERE l.target=? OR l.target=? COLLATE NOCASE GROUP BY d.path ORDER BY d.title",
            (doc["id"], doc["title"]))

    def graph(self, include_archived: bool = False) -> dict:
        nodes = self._rows(
            "SELECT id, title, type, section, status, archived, favorite, category, tower FROM documents "
            "WHERE COALESCE(type,'') != 'system'" + ("" if include_archived else " AND archived=0"))
        by_id = {n["id"]: n for n in nodes}
        by_title = {n["title"].lower(): n["id"] for n in nodes}
        path_to_id = {r["path"]: r["id"] for r in self._rows("SELECT path, id FROM documents")}
        edges, seen = [], set()
        for link in self._rows("SELECT src_path, target, rel FROM links"):
            src = path_to_id.get(link["src_path"])
            dst = link["target"] if link["target"] in by_id else by_title.get(link["target"].lower())
            if not src or not dst or src not in by_id or src == dst:
                continue
            key = (src, dst)
            if key in seen:
                continue
            seen.add(key)
            edges.append({"source": src, "target": dst, "rel": link["rel"]})
        return {"nodes": nodes, "edges": edges}

    # -- search ------------------------------------------------------------------------
    @staticmethod
    def fts_query(q: str) -> Optional[str]:
        tokens = re.findall(r"\w+", q, flags=re.UNICODE)
        return " ".join(f'"{t}"*' for t in tokens) if tokens else None

    def search(self, q: str, limit: int = 30, include_related: bool = True, **f) -> list[dict]:
        fts = self.fts_query(q)
        if not fts:
            return []
        f.setdefault("exclude_system", False)
        f.setdefault("archived", "include")
        where, params = self._where(f, alias="d.")
        extra = where.replace(" WHERE ", " AND ", 1) if where else ""
        sql = (
            f"SELECT {LIST_COLUMNS_D}, snippet(docs_fts, 4, '{HL_START}', '{HL_END}', '…', 18) AS snippet, "
            f"bm25(docs_fts, 0, 10.0, 5.0, 3.0, 1.0) AS score "
            f"FROM docs_fts JOIN documents d ON d.path = docs_fts.path "
            f"WHERE docs_fts MATCH ?{extra} ORDER BY d.archived, score LIMIT ?"
        )
        try:
            rows = self._rows(sql, (fts, *params, int(limit)))
        except sqlite3.OperationalError:
            return []
        for r in rows:
            r["match"] = "text"
        if include_related and rows and len(rows) < limit:
            # Documents connected to the best matches ("related document names").
            seen = {r["path"] for r in rows}
            allowed_where, allowed_params = self._where(f)
            for hit in list(rows[:5]):
                for b in self.backlinks(hit):
                    if b["path"] in seen or len(rows) >= limit:
                        continue
                    cond = allowed_where.replace(" WHERE ", " AND ", 1) if allowed_where else ""
                    d = self._rows(f"SELECT {LIST_COLUMNS} FROM documents WHERE path=?{cond}",
                                   (b["path"], *allowed_params))
                    if not d:
                        continue
                    seen.add(b["path"])
                    rows.append({**d[0], "snippet": f"Collegato a {HL_START}{hit['title']}{HL_END}",
                                 "score": 0, "match": "related", "via": hit["id"]})
        for r in rows:
            r["related_count"] = self.scalar("SELECT count(*) FROM links WHERE src_path=?", (r["path"],))
        return rows

    def suggest(self, q: str, limit: int = 8) -> dict:
        q = q.strip()
        if not q:
            return {"titles": [], "tags": []}
        titles = self._rows(
            "SELECT id, title, type FROM documents WHERE title LIKE ? AND archived=0 "
            "AND COALESCE(type,'') != 'system' "
            "ORDER BY CASE WHEN title LIKE ? THEN 0 ELSE 1 END, length(title) LIMIT ?",
            (f"%{q}%", f"{q}%", limit))
        tags = self._rows("SELECT tag, count(*) AS n FROM tags WHERE tag LIKE ? GROUP BY tag ORDER BY n DESC LIMIT 6",
                          (f"{q.lower()}%",))
        return {"titles": titles, "tags": tags}

    # -- activity & access -----------------------------------------------------------------
    def activity(self, limit: int = 20) -> list[dict]:
        rows = self._rows("SELECT * FROM activity ORDER BY at DESC LIMIT ?", (limit,))
        docs = {d["id"]: d for d in self._rows("SELECT id, title, type, archived FROM documents")}
        by_slug = {slugify(i, 120): d for i, d in docs.items()}
        return [{**r, "doc": docs.get(r["doc_id"]) or by_slug.get(r["doc_id"])} for r in rows]

    def touch(self, doc_id: str) -> None:
        with self.lock:
            self.conn.execute("INSERT OR REPLACE INTO access VALUES (?, ?)", (doc_id, time.time()))
            self.conn.commit()

    def recently_opened(self, limit: int = 8) -> list[dict]:
        return self._rows(
            f"SELECT {LIST_COLUMNS_D}, a.at AS opened_at FROM access a JOIN documents d ON d.id = a.doc_id "
            "WHERE d.archived = 0 GROUP BY d.id ORDER BY a.at DESC LIMIT ?", (limit,))
