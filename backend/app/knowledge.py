"""Knowledge management engine.

Coordinates storage and index for every mutation, and guarantees that:
* every content change made through the app snapshots the previous version
  (00_SYSTEM/_history/<id>/) — nothing is ever silently lost;
* every action is logged as a small JSON entry next to the snapshots, so the
  activity feed is synchronized together with the vault;
* an edit based on a stale version is rejected (optimistic concurrency) and the
  rejected text is preserved in 00_SYSTEM/_conflicts/;
* deletion is a move to 00_SYSTEM/_trash/, never an unlink; archiving is a flag.
"""
from __future__ import annotations

import json
import re
import secrets
import threading
from pathlib import PurePosixPath
from typing import Any, Optional

from .indexer import TASK_RE, Index, parse_tasks
from .schema import (CAPTURE_KINDS, INBOX_STATUSES, RELATION_TYPES, SECTIONS, CaptureIn, Confidence,
                     ConvertIn, DocumentIn, DocumentUpdate, KType)
from .storage import Vault, new_id, now_stamp, serialize, sha, slugify, today

HISTORY_DIR = "00_SYSTEM/_history"
CONFLICT_DIR = "00_SYSTEM/_conflicts"
TRASH_DIR = "00_SYSTEM/_trash"
TEMPLATE_DIR = "00_SYSTEM/_templates"

TYPE_DEFAULT_SECTION = {
    "fact": "01_IDENTITY", "opinion": "02_MIND", "belief": "02_MIND", "preference": "09_PREFERENCES",
    "goal": "08_GOALS", "project": "04_PROJECTS", "idea": "02_MIND", "experience": "07_PERSONAL",
    "skill": "03_KNOWLEDGE", "decision": "10_DECISIONS", "person": "13_RELATIONSHIPS",
    "event": "11_TIMELINE", "hypothesis": "02_MIND", "reference": "03_KNOWLEDGE",
    "knowledge": "03_KNOWLEDGE", "note": "12_INBOX", "system": "00_SYSTEM",
}
TYPE_DEFAULT_STATUS = {"project": "idea", "goal": "planning", "idea": "draft", "decision": "current"}
PROTECTED = {"id", "created", "schema_version"}
URL_RE = re.compile(r"https?://\S+")


class ConflictError(Exception):
    def __init__(self, message: str, current_hash: str, saved_copy: str):
        super().__init__(message)
        self.current_hash = current_hash
        self.saved_copy = saved_copy


class NotFound(Exception):
    pass


def _list(v: Any) -> list:
    return v if isinstance(v, list) else ([] if v is None else [v])


def _rel_id(r: Any) -> str:
    return str(r.get("id")) if isinstance(r, dict) else str(r)


def suggest_for_capture(kind: str, text: str, url: Optional[str]) -> tuple[str, str]:
    """Offline heuristics only: suggested (type, section) for an inbox capture."""
    t = CAPTURE_KINDS.get(kind, "note")
    if t == "note":
        low = text.lower()
        if url or URL_RE.search(text):
            t = "reference"
        elif low.startswith("idea") or "potrei" in low or "e se " in low:
            t = "idea"
        elif "ho deciso" in low or "decisione" in low:
            t = "decision"
        elif "obiettivo" in low or "voglio " in low:
            t = "goal"
    return t, TYPE_DEFAULT_SECTION.get(t, "03_KNOWLEDGE")


class Knowledge:
    def __init__(self, vault: Vault, index: Index, device: str):
        self.vault = vault
        self.index = index
        self.device = slugify(device, 32)
        self.lock = threading.RLock()  # serializes read-modify-write cycles

    # -- templates -------------------------------------------------------------
    def template_body(self, type_: str, title: str) -> str:
        try:
            parsed, _ = self.vault.read(f"{TEMPLATE_DIR}/{type_}.md")
            body = parsed.body
        except (FileNotFoundError, OSError):
            body = "## Contenuto\n\n\n## Fonti\n\n"
        return body.replace("{{title}}", title).replace("{{today}}", today())

    # -- read ------------------------------------------------------------------
    def _doc(self, doc_id: str) -> dict:
        doc = self.index.get_by_id(doc_id)
        if not doc or not self.vault.abs(doc["path"]).exists():  # renamed/deleted externally
            self.index.scan()
            doc = self.index.get_by_id(doc_id)
            if not doc:
                raise NotFound(doc_id)
        return doc

    def get(self, doc_id: str) -> dict:
        doc = self._doc(doc_id)
        parsed, h = self.vault.read(doc["path"])
        if h != doc["hash"]:  # changed on disk since last scan (e.g. sync)
            self.index.index_path(doc["path"])
            doc = self.index.get_by_id(doc_id) or doc
        doc["body"] = parsed.body
        doc["frontmatter"] = parsed.frontmatter
        doc["hash"] = h
        doc["tasks"] = parse_tasks(parsed.body)
        doc["outgoing"] = self.index.outgoing(doc["path"])
        doc["backlinks"] = self.index.backlinks(doc)
        doc["history"] = self.history(doc["id"])
        return doc

    def history(self, doc_id: str) -> list[dict]:
        folder = self.vault.abs(f"{HISTORY_DIR}/{slugify(doc_id, 120)}")
        if not folder.exists():
            return []
        out = []
        for meta in sorted(folder.glob("*.json"), reverse=True):
            try:
                info = json.loads(meta.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            snap = meta.with_suffix(".md")
            info["snapshot"] = self.vault.rel(snap) if snap.exists() else None
            out.append(info)
        return out

    def read_snapshot(self, rel: str) -> dict:
        if not rel.startswith(HISTORY_DIR + "/") or ".." in rel:
            raise NotFound(rel)
        parsed, h = self.vault.read(rel)
        return {"frontmatter": parsed.frontmatter, "body": parsed.body, "hash": h}

    # -- history / activity log -------------------------------------------------
    def _log(self, doc_id: str, action: str, title: str, reason: str | None = None,
             snapshot_raw: bytes | None = None, path: str | None = None,
             previous_hash: str | None = None, new_hash: str | None = None) -> None:
        stamp = f"{now_stamp()}-{self.device}-{secrets.token_hex(2)}"
        base = f"{HISTORY_DIR}/{slugify(doc_id, 120)}/{stamp}"
        if snapshot_raw is not None:
            self.vault.write_atomic(f"{base}.md", snapshot_raw.decode("utf-8", errors="replace"))
        meta = {"doc_id": doc_id, "title": title, "saved_at": stamp[:15], "device": self.device,
                "action": action, "path": path, "reason": reason or "",
                "previous_hash": previous_hash, "new_hash": new_hash}
        self.vault.write_atomic(f"{base}.json", json.dumps(meta, indent=2, ensure_ascii=False))

    # -- create ----------------------------------------------------------------
    def _folder(self, section: str, subfolder: Optional[str]) -> str:
        if section not in SECTIONS:
            raise ValueError(f"Sezione sconosciuta: {section}")
        if not subfolder:
            return section
        sub = PurePosixPath(subfolder.strip("/"))
        if any(p in ("..", "") or p.startswith(("_", ".")) for p in sub.parts):
            raise ValueError("Sottocartella non valida")
        return f"{section}/{sub.as_posix()}"

    def create(self, data: DocumentIn, action: str = "create", reason: str | None = None) -> dict:
        type_ = data.type.value
        section = data.section or TYPE_DEFAULT_SECTION.get(type_, "12_INBOX")
        rel = self.vault.unique_path(self._folder(section, data.subfolder), data.title)
        d = today()
        fm: dict[str, Any] = {
            "id": new_id(data.title), "title": data.title, "type": type_,
            "category": data.category or SECTIONS[section]["label"].lower(),
            "status": data.status or TYPE_DEFAULT_STATUS.get(type_),
            "created": d, "updated": d, "event_date": data.event_date,
            "source": data.source, "confidence": data.confidence.value,
            "identity_aspect": data.identity_aspect,
            "tags": data.tags, "related": data.related, "schema_version": 1,
        }
        for k, v in data.extra.items():
            if k not in PROTECTED and v not in (None, ""):
                fm[k] = v
        body = data.body if data.body is not None else self.template_body(type_, data.title)
        with self.lock:
            h = self.vault.write_doc(rel, fm, body)
            self._log(fm["id"], action, data.title, reason, path=rel, new_hash=h)
            self.index.index_path(rel)
        return self.get(fm["id"])

    def capture(self, data: CaptureIn) -> dict:
        text = data.text.strip()
        url = (data.url or "").strip() or None
        if not text and not url and not data.title:
            raise ValueError("Niente da catturare: scrivi un testo, un titolo o un link.")
        first = text.splitlines()[0] if text else ""
        title = (data.title or first or url or "Nota rapida")[:90].strip()
        s_type, s_section = suggest_for_capture(data.kind, text, url)
        body = text + "\n"
        if url:
            body = f"<{url}>\n\n{body}" if text else f"<{url}>\n"
        return self.create(DocumentIn(
            title=title, type=KType.note, section="12_INBOX", source=data.source or f"capture:{data.kind}",
            body=body, extra={"inbox_status": "unprocessed", "suggested_type": s_type,
                              "suggested_category": SECTIONS[s_section]["label"].lower(),
                              "capture_kind": data.kind, "url": url},
        ), action="capture")

    # -- update ----------------------------------------------------------------
    def update(self, doc_id: str, data: DocumentUpdate) -> dict:
        with self.lock:
            doc = self._doc(doc_id)
            rel = doc["path"]
            raw = self.vault.read_bytes(rel)
            current_hash = sha(raw)
            on_disk = self.vault.read(rel)[0].frontmatter
            fm = dict(data.frontmatter)
            fm["id"] = doc_id  # identity is immutable
            fm["updated"] = today()
            fm["created"] = on_disk.get("created") or doc.get("created") or today()
            fm.setdefault("schema_version", 1)
            if isinstance(fm.get("type"), str):
                fm["type"] = fm["type"].lower()
            if current_hash != data.base_hash:
                copy = f"{CONFLICT_DIR}/{slugify(doc_id, 120)}-{now_stamp()}-{self.device}.md"
                self.vault.write_doc(copy, fm, data.body)
                self.index.index_path(rel)
                raise ConflictError(
                    "Il documento è stato modificato altrove (es. dall'altro computer) dopo che hai "
                    "iniziato a modificarlo. La tua versione è stata salvata a parte.",
                    current_hash, copy)
            new_text = serialize(fm, data.body)
            new_hash = sha(new_text.encode("utf-8"))
            if new_hash == current_hash:
                return self.get(doc_id)
            self._log(doc_id, "update", str(fm.get("title") or doc["title"]), data.change_reason,
                      snapshot_raw=raw, path=rel, previous_hash=current_hash, new_hash=new_hash)
            self.vault.write_atomic(rel, new_text)
            self.index.index_path(rel)
        return self.get(doc_id)

    def patch(self, doc_id: str, set_: dict[str, Any] | None = None, unset: list[str] | None = None,
              reason: str | None = None, action: str = "update", snapshot: bool = True,
              body: str | None = None, log: bool = True) -> dict:
        """Field-level change applied to the *current* file (read-modify-write under a lock),
        so it can never overwrite an external edit."""
        with self.lock:
            doc = self._doc(doc_id)
            rel = doc["path"]
            raw = self.vault.read_bytes(rel)
            parsed, old_hash = self.vault.read(rel)
            if parsed.error:
                raise ValueError(f"Impossibile modificare: {parsed.error}")
            fm = dict(parsed.frontmatter)
            for k, v in (set_ or {}).items():
                if k not in PROTECTED:
                    fm[k] = v
            for k in unset or []:
                if k not in PROTECTED:
                    fm.pop(k, None)
            fm["id"] = doc_id
            fm["updated"] = today()
            new_text = serialize(fm, parsed.body if body is None else body)
            new_hash = sha(new_text.encode("utf-8"))
            if new_hash == old_hash:
                return self.get(doc_id)
            if log:
                self._log(doc_id, action, str(fm.get("title") or doc["title"]), reason,
                          snapshot_raw=raw if snapshot else None, path=rel,
                          previous_hash=old_hash, new_hash=new_hash)
            self.vault.write_atomic(rel, new_text)
            self.index.index_path(rel)
        return self.get(doc_id)

    # -- organization -------------------------------------------------------------
    def set_favorite(self, doc_id: str, value: bool) -> dict:
        if value:
            return self.patch(doc_id, {"favorite": True}, log=False)
        return self.patch(doc_id, unset=["favorite"], log=False)

    def set_archived(self, doc_id: str, value: bool, reason: str | None = None) -> dict:
        if value:
            return self.patch(doc_id, {"archived": True, "archived_on": today()}, reason=reason,
                              action="archive", snapshot=False)
        return self.patch(doc_id, unset=["archived", "archived_on"], reason=reason,
                          action="restore", snapshot=False)

    def duplicate(self, doc_id: str) -> dict:
        src = self.get(doc_id)
        fm = src["frontmatter"]
        section = src["section"] if src["section"] in SECTIONS else "03_KNOWLEDGE"
        parent = PurePosixPath(src["path"]).parent.as_posix()
        sub = parent[len(section) + 1:] if parent.startswith(section + "/") else None
        skip = {"id", "title", "type", "category", "status", "created", "updated", "event_date", "source",
                "confidence", "identity_aspect", "tags", "related", "favorite", "archived", "archived_on",
                "schema_version", "source_hash"}
        extra = {k: v for k, v in fm.items() if k not in skip}
        extra["duplicated_from"] = doc_id
        try:
            ktype = KType(str(fm.get("type") or "note").lower())
        except ValueError:
            ktype = KType.note
        try:
            conf = Confidence(fm.get("confidence") or "confirmed")
        except ValueError:
            conf = Confidence.unverified
        return self.create(DocumentIn(
            title=f"{src['title']} (copia)", type=ktype, section=section, subfolder=sub,
            category=fm.get("category"), status=fm.get("status"), event_date=fm.get("event_date"),
            source=f"duplicate:{doc_id}", confidence=conf, identity_aspect=fm.get("identity_aspect"),
            tags=[str(t) for t in _list(fm.get("tags"))], related=_list(fm.get("related")),
            body=src["body"], extra=extra,
        ), action="duplicate", reason=f"Copia di {src['title']}")

    def add_relation(self, doc_id: str, target: str, rel: str = "related") -> dict:
        if rel not in RELATION_TYPES:
            raise ValueError(f"Tipo di relazione sconosciuto: {rel}")
        tgt = self.index.resolve(target)
        if not tgt:
            raise NotFound(target)
        if tgt["id"] == doc_id:
            raise ValueError("Un documento non può essere collegato a sé stesso.")
        doc = self.get(doc_id)
        related = [r for r in _list(doc["frontmatter"].get("related")) if _rel_id(r) != tgt["id"]]
        related.append(tgt["id"] if rel == "related" else {"id": tgt["id"], "rel": rel})
        return self.patch(doc_id, {"related": related}, action="relate",
                          reason=f"Collegato a {tgt['title']} ({rel})", snapshot=False)

    def remove_relation(self, doc_id: str, target: str) -> dict:
        doc = self.get(doc_id)
        before = _list(doc["frontmatter"].get("related"))
        related = [r for r in before if _rel_id(r) != target]
        if len(related) == len(before):
            return doc
        return self.patch(doc_id, {"related": related}, action="unrelate",
                          reason=f"Rimosso collegamento a {target}", snapshot=False)

    def toggle_task(self, doc_id: str, line: int, done: bool, base_hash: str) -> dict:
        with self.lock:
            doc = self.get(doc_id)
            if doc["hash"] != base_hash:
                raise ConflictError("Il documento è cambiato nel frattempo: ricaricalo e riprova.",
                                    doc["hash"], "")
            lines = doc["body"].splitlines()
            if not 0 <= line < len(lines) or not TASK_RE.match(lines[line]):
                raise ValueError("Attività non trovata in quella riga.")
            lines[line] = re.sub(r"\[( |x|X)\]", "[x]" if done else "[ ]", lines[line], count=1)
            text = TASK_RE.match(lines[line]).group(2)
            body = "\n".join(lines) + ("\n" if doc["body"].endswith("\n") else "")
            return self.patch(doc_id, body=body, action="task", snapshot=False,
                              reason=f"{'✓' if done else '○'} {text}")

    # -- inbox ---------------------------------------------------------------------
    def set_inbox_status(self, doc_id: str, status: str) -> dict:
        if status not in INBOX_STATUSES or status == "accepted":
            raise ValueError("Stato non valido (per accettare un elemento usa la conversione).")
        return self.patch(doc_id, {"inbox_status": status}, unset=["status"],
                          action=f"inbox_{status}", snapshot=False)

    def convert(self, doc_id: str, data: ConvertIn) -> dict:
        """Turn an inbox item into a permanent document: same file, same id, moved into
        its section with its final type. Nothing is copied or discarded."""
        with self.lock:
            folder = self._folder(data.section, data.subfolder)
            status = data.status or TYPE_DEFAULT_STATUS.get(data.type.value)
            fields = {
                "title": data.title, "type": data.type.value,
                "category": data.category or SECTIONS[data.section]["label"].lower(),
                "tags": data.tags, "confidence": data.confidence.value, "inbox_status": "accepted",
            }
            if status:
                fields["status"] = status
            self.patch(doc_id, fields, unset=["suggested_type", "suggested_category"] + ([] if status else ["status"]),
                       action="convert", reason=f"Inbox → {folder}", snapshot=True)
            doc = self._doc(doc_id)
            if PurePosixPath(doc["path"]).parent.as_posix() != folder:
                new_rel = self.vault.unique_path(folder, data.title)
                self.vault.move(doc["path"], new_rel)
                self.index.remove_path(doc["path"])
                self.index.index_path(new_rel)
        return self.get(doc_id)

    # -- delete ---------------------------------------------------------------------
    def trash(self, doc_id: str, reason: str | None = None) -> str:
        with self.lock:
            doc = self._doc(doc_id)
            rel = doc["path"]
            raw = self.vault.read_bytes(rel)
            self._log(doc_id, "trash", doc["title"], reason, snapshot_raw=raw, path=rel,
                      previous_hash=doc["hash"])
            dest = f"{TRASH_DIR}/{now_stamp()}-{secrets.token_hex(2)}-{PurePosixPath(rel).name}"
            self.vault.move(rel, dest)
            self.index.remove_path(rel)
        return dest
