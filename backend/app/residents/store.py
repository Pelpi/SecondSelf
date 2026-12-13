"""Per-device storage of the inhabitants' work (STATE folder, never synchronised).

residents.db
  jobs      — every task: who, what, which documents, status, result, sources, confidence
  notices   — the Notice Board and the Quest Board (proposals the owner reviews)
  reports   — Council sessions and Chronicles, one per period (reused, never regenerated on view)
  events    — the inhabitants' log: job lifecycle and the owner's decisions (no document text)
  analyzed  — which documents an agent already analysed, at which content hash (no repeats)
residents.json — settings (frequency, quantity, kinds, agents, hours, silent mode, schedule state)
"""
from __future__ import annotations

import json
import os
import sqlite3
import threading
from pathlib import Path
from typing import Any, Optional

from ..ai.store import new_token, now_iso

DDL = """
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY, agent TEXT NOT NULL, kind TEXT NOT NULL, description TEXT NOT NULL,
    params TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL, priority INTEGER NOT NULL DEFAULT 5,
    trigger TEXT NOT NULL DEFAULT 'manual', parent TEXT, period TEXT, fingerprint TEXT,
    created TEXT NOT NULL, started TEXT, finished TEXT, attempts INTEGER NOT NULL DEFAULT 0,
    documents TEXT NOT NULL DEFAULT '[]', result TEXT, sources TEXT NOT NULL DEFAULT '[]',
    confidence REAL, error TEXT, model TEXT, progress TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, priority, created);
CREATE INDEX IF NOT EXISTS idx_jobs_agent ON jobs(agent, created);
CREATE TABLE IF NOT EXISTS notices (
    id TEXT PRIMARY KEY, board TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}', agent TEXT, job TEXT,
    confidence REAL, status TEXT NOT NULL DEFAULT 'new', period TEXT, fingerprint TEXT,
    project TEXT, created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notices_fp ON notices(board, fingerprint);
CREATE INDEX IF NOT EXISTS idx_notices_status ON notices(board, status, created);
CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, period TEXT NOT NULL, title TEXT NOT NULL,
    data TEXT NOT NULL, created TEXT NOT NULL, job TEXT, archived_doc TEXT,
    UNIQUE(kind, period)
);
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
    target TEXT, detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_at ON events(at);
CREATE TABLE IF NOT EXISTS analyzed (
    agent TEXT NOT NULL, doc_id TEXT NOT NULL, hash TEXT NOT NULL, at TEXT NOT NULL,
    PRIMARY KEY (agent, doc_id)
);
"""

JSON_COLS = {"params", "documents", "result", "sources", "data", "progress"}
STATUSES = ("queued", "running", "completed", "needs_review", "failed", "cancelled")
TERMINAL = ("completed", "needs_review", "failed", "cancelled")


def _row(r: Optional[sqlite3.Row]) -> Optional[dict]:
    if r is None:
        return None
    d = dict(r)
    for k in JSON_COLS & d.keys():
        if d[k] is not None:
            try:
                d[k] = json.loads(d[k])
            except ValueError:
                pass
    return d


class ResidentsStore:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.conn = sqlite3.connect(str(path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL")
        with self.lock:
            self.conn.executescript(DDL)
            self.conn.commit()

    def rows(self, sql: str, params: tuple = ()) -> list[dict]:
        with self.lock:
            return [_row(r) for r in self.conn.execute(sql, params).fetchall()]

    def one(self, sql: str, params: tuple = ()) -> Optional[dict]:
        with self.lock:
            return _row(self.conn.execute(sql, params).fetchone())

    def execute(self, sql: str, params: tuple = ()) -> int:
        with self.lock:
            cur = self.conn.execute(sql, params)
            self.conn.commit()
            return cur.rowcount

    # -- jobs --------------------------------------------------------------------
    def add_job(self, agent: str, kind: str, description: str, params: dict, priority: int = 5,
                trigger: str = "manual", parent: Optional[str] = None, period: Optional[str] = None,
                fingerprint: Optional[str] = None) -> dict:
        jid = new_token("job")
        self.execute("INSERT INTO jobs (id, agent, kind, description, params, status, priority, trigger, parent, period,"
                     " fingerprint, created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                     (jid, agent, kind, description, json.dumps(params, ensure_ascii=False), "queued", priority,
                      trigger, parent, period, fingerprint, now_iso()))
        return self.job(jid)

    def job(self, jid: str) -> Optional[dict]:
        return self.one("SELECT * FROM jobs WHERE id=?", (jid,))

    def update_job(self, jid: str, **fields: Any) -> None:
        if not fields:
            return
        cols, vals = [], []
        for k, v in fields.items():
            cols.append(f"{k}=?")
            vals.append(json.dumps(v, ensure_ascii=False) if k in JSON_COLS and v is not None else v)
        self.execute(f"UPDATE jobs SET {', '.join(cols)} WHERE id=?", (*vals, jid))

    def jobs(self, status: Optional[str] = None, agent: Optional[str] = None, limit: int = 100,
             parent: Optional[str] = None) -> list[dict]:
        where, params = [], []
        if status:
            where.append("status=?"); params.append(status)
        if agent:
            where.append("agent=?"); params.append(agent)
        if parent:
            where.append("parent=?"); params.append(parent)
        w = (" WHERE " + " AND ".join(where)) if where else ""
        return self.rows(f"SELECT * FROM jobs{w} ORDER BY created DESC LIMIT ?", (*params, limit))

    def next_job(self) -> Optional[dict]:
        return self.one("SELECT * FROM jobs WHERE status='queued' ORDER BY priority ASC, created ASC LIMIT 1")

    def find_job(self, fingerprint: str) -> Optional[dict]:
        return self.one("SELECT * FROM jobs WHERE fingerprint=? AND status IN ('queued','running','completed','needs_review')"
                        " ORDER BY created DESC LIMIT 1", (fingerprint,))

    # -- notices ------------------------------------------------------------------
    def add_notice(self, board: str, kind: str, title: str, body: str = "", data: Optional[dict] = None,
                   agent: Optional[str] = None, job: Optional[str] = None, confidence: Optional[float] = None,
                   period: Optional[str] = None, fingerprint: Optional[str] = None) -> Optional[dict]:
        nid = new_token("ntc")
        t = now_iso()
        try:
            self.execute("INSERT INTO notices (id, board, kind, title, body, data, agent, job, confidence, status, period,"
                         " fingerprint, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                         (nid, board, kind, title[:300], body, json.dumps(data or {}, ensure_ascii=False), agent, job,
                          confidence, "new", period, fingerprint or nid, t, t))
        except sqlite3.IntegrityError:
            return None              # the same proposal is already on the board
        return self.notice(nid)

    def notice(self, nid: str) -> Optional[dict]:
        return self.one("SELECT * FROM notices WHERE id=?", (nid,))

    def notices(self, board: str, status: Optional[str] = None, limit: int = 200) -> list[dict]:
        if status == "open":
            return self.rows("SELECT * FROM notices WHERE board=? AND status IN ('new','seen') ORDER BY created DESC LIMIT ?",
                             (board, limit))
        if status:
            return self.rows("SELECT * FROM notices WHERE board=? AND status=? ORDER BY created DESC LIMIT ?",
                             (board, status, limit))
        return self.rows("SELECT * FROM notices WHERE board=? ORDER BY created DESC LIMIT ?", (board, limit))

    def update_notice(self, nid: str, **fields: Any) -> None:
        cols, vals = [], []
        for k, v in fields.items():
            cols.append(f"{k}=?")
            vals.append(json.dumps(v, ensure_ascii=False) if k == "data" else v)
        cols.append("updated=?"); vals.append(now_iso())
        self.execute(f"UPDATE notices SET {', '.join(cols)} WHERE id=?", (*vals, nid))

    # -- reports ------------------------------------------------------------------
    def report(self, kind: str, period: str) -> Optional[dict]:
        return self.one("SELECT * FROM reports WHERE kind=? AND period=?", (kind, period))

    def save_report(self, kind: str, period: str, title: str, data: dict, job: Optional[str] = None) -> dict:
        rid = new_token("rep")
        with self.lock:
            self.conn.execute("DELETE FROM reports WHERE kind=? AND period=?", (kind, period))
            self.conn.execute("INSERT INTO reports (id, kind, period, title, data, created, job) VALUES (?,?,?,?,?,?,?)",
                              (rid, kind, period, title, json.dumps(data, ensure_ascii=False), now_iso(), job))
            self.conn.commit()
        return self.report(kind, period)

    def reports(self, kind: Optional[str] = None, limit: int = 60) -> list[dict]:
        if kind:
            return self.rows("SELECT id, kind, period, title, created, archived_doc FROM reports WHERE kind=? "
                             "ORDER BY period DESC LIMIT ?", (kind, limit))
        return self.rows("SELECT id, kind, period, title, created, archived_doc FROM reports ORDER BY created DESC LIMIT ?",
                         (limit,))

    # -- events (audit of the inhabitants) ---------------------------------------------
    def event(self, actor: str, action: str, target: Optional[str] = None, detail: str = "") -> None:
        self.execute("INSERT INTO events (at, actor, action, target, detail) VALUES (?,?,?,?,?)",
                     (now_iso(), actor, action, target, detail[:400]))

    def events(self, limit: int = 300, actor: Optional[str] = None) -> list[dict]:
        if actor:
            return self.rows("SELECT * FROM events WHERE actor=? ORDER BY id DESC LIMIT ?", (actor, limit))
        return self.rows("SELECT * FROM events ORDER BY id DESC LIMIT ?", (limit,))

    # -- analysed documents ------------------------------------------------------------
    def analyzed(self, agent: str) -> dict[str, str]:
        return {r["doc_id"]: r["hash"] for r in self.rows("SELECT doc_id, hash FROM analyzed WHERE agent=?", (agent,))}

    def mark_analyzed(self, agent: str, docs: list[tuple[str, str]]) -> None:
        with self.lock:
            self.conn.executemany("INSERT OR REPLACE INTO analyzed VALUES (?,?,?,?)",
                                  [(agent, d, h, now_iso()) for d, h in docs])
            self.conn.commit()


DEFAULT_SETTINGS: dict[str, Any] = {
    # The Council: "manual", "on_open" (first opening of the day), "morning", "evening"
    "council": "on_open",
    "on_import": True,                 # the Archivist looks at new files (deterministic)
    "weekly_chronicle": True,          # the Chronicler writes the week's chronicle on Mondays
    "monthly_chronicle": True,
    "use_model_in_background": True,   # scheduled work may call the LOCAL model (never an external one)
    "max_discoveries": 3,              # per day
    "max_quests": 5,                   # open suggested activities at once
    "kinds": {"discovery": True, "rediscovery": True, "opportunity": True},
    "agents": {"archivist": True, "cartographer": True, "inventor": True, "chronicler": True, "researcher": True},
    "quiet_hours": [22, 7],            # no scheduled model work between these hours (local time)
    "silent": False,                   # no message on the castle, the board still fills
    "include_private_tower": False,    # discoveries and quests may mention private buildings (Torre Personale)
    "max_model_jobs_per_hour": 12,
    "job_timeout": 240,                # seconds for one model step
    "schedule_state": {},              # last run of each schedule (internal)
}


class ResidentsSettings:
    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.RLock()
        self.data = json.loads(json.dumps(DEFAULT_SETTINGS))
        if path.exists():
            try:
                stored = json.loads(path.read_text(encoding="utf-8"))
                for k, v in stored.items():
                    if k in self.data:
                        if isinstance(self.data[k], dict) and isinstance(v, dict) and k != "schedule_state":
                            self.data[k].update(v)
                        else:
                            self.data[k] = v
            except (OSError, ValueError):
                pass

    def save(self) -> None:
        with self.lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.data, indent=2, ensure_ascii=False), encoding="utf-8")
            os.replace(tmp, self.path)

    def public(self) -> dict:
        return {k: v for k, v in self.data.items() if k != "schedule_state"}

    def update(self, patch: dict) -> dict:
        with self.lock:
            for k, v in patch.items():
                if k not in DEFAULT_SETTINGS or k == "schedule_state":
                    continue
                if isinstance(DEFAULT_SETTINGS[k], dict) and isinstance(v, dict):
                    self.data[k].update({kk: vv for kk, vv in v.items() if kk in DEFAULT_SETTINGS[k]})
                else:
                    self.data[k] = v
            self.save()
        return self.public()
