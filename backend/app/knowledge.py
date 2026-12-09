"""Knowledge management engine.

Coordinates storage and index for every mutation, and guarantees that:
* every change made through the app snapshots the previous version
  (00_SYSTEM/_history/<id>/) — nothing is ever silently lost;
* an edit based on a stale version is rejected (optimistic concurrency) and the
  rejected text is preserved in 00_SYSTEM/_conflicts/;
* deletion is a move to 00_SYSTEM/_trash/, never an unlink.
"""
from __future__ import annotations

import json
from pathlib import PurePosixPath
from typing import Any

from .indexer import Index
from .schema import SECTIONS, CaptureIn, DocumentIn, DocumentUpdate, KType
from .storage import Vault, new_id, now_stamp, serialize, sha, slugify, today

HISTORY_DIR = "00_SYSTEM/_history"
CONFLICT_DIR = "00_SYSTEM/_conflicts"
TRASH_DIR = "00_SYSTEM/_trash"
TEMPLATE_DIR = "00_SYSTEM/_templates"

TYPE_DEFAULT_SECTION = {
    "fact": "01_IDENTITY", "opinion": "02_MIND", "belief": "02_MIND", "preference": "09_PREFERENCES",
    "goal": "08_GOALS", "project": "04_PROJECTS", "idea": "12_INBOX", "experience": "07_PERSONAL",
    "skill": "03_KNOWLEDGE", "decision": "10_DECISIONS", "person": "13_RELATIONSHIPS",
    "event": "11_TIMELINE", "hypothesis": "02_MIND", "reference": "03_KNOWLEDGE",
    "knowledge": "03_KNOWLEDGE", "note": "12_INBOX", "system": "00_SYSTEM",
}

TYPE_DEFAULT_STATUS = {"project": "idea", "goal": "planned", "idea": "draft", "note": "unprocessed",
                       "decision": "current"}


class ConflictError(Exception):
    def __init__(self, message: str, current_hash: str, saved_copy: str):
        super().__init__(message)
        self.current_hash = current_hash
        self.saved_copy = saved_copy


class NotFound(Exception):
    pass


class Knowledge:
    def __init__(self, vault: Vault, index: Index, device: str):
        self.vault = vault
        self.index = index
        self.device = slugify(device, 32)

    # -- templates -------------------------------------------------------------
    def template_body(self, type_: str, title: str) -> str:
        rel = f"{TEMPLATE_DIR}/{type_}.md"
        try:
            parsed, _ = self.vault.read(rel)
            body = parsed.body
        except (FileNotFoundError, OSError):
            body = "## Contenuto\n\n\n## Fonti\n\n"
        return body.replace("{{title}}", title).replace("{{today}}", today())

    # -- read ------------------------------------------------------------------
    def get(self, doc_id: str) -> dict:
        doc = self.index.get_by_id(doc_id)
        if not doc:
            raise NotFound(doc_id)
        try:
            parsed, h = self.vault.read(doc["path"])
        except FileNotFoundError:
            self.index.remove_path(doc["path"])
            raise NotFound(doc_id)
        if h != doc["hash"]:  # changed on disk since last scan (e.g. sync)
            self.index.index_path(doc["path"])
            doc = self.index.get_by_id(doc_id) or doc
        doc["body"] = parsed.body
        doc["frontmatter"] = parsed.frontmatter
        doc["hash"] = h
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
                info["snapshot"] = self.vault.rel(meta.with_suffix(".md"))
                out.append(info)
            except (OSError, json.JSONDecodeError):
                continue
        return out

    def read_snapshot(self, rel: str) -> dict:
        if not rel.startswith(HISTORY_DIR + "/"):
            raise NotFound(rel)
        parsed, h = self.vault.read(rel)
        return {"frontmatter": parsed.frontmatter, "body": parsed.body, "hash": h}

    # -- create ----------------------------------------------------------------
    def create(self, data: DocumentIn) -> dict:
        type_ = data.type.value
        section = data.section or TYPE_DEFAULT_SECTION.get(type_, "12_INBOX")
        if section not in SECTIONS:
            raise ValueError(f"Sezione sconosciuta: {section}")
        folder = section
        if data.subfolder:
            sub = PurePosixPath(data.subfolder.strip("/"))
            if any(p in ("..", "") or p.startswith(("_", ".")) for p in sub.parts):
                raise ValueError("Sottocartella non valida")
            folder = f"{section}/{sub.as_posix()}"
        rel = self.vault.unique_path(folder, data.title)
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
        body = data.body if data.body is not None else self.template_body(type_, data.title)
        self.vault.write_doc(rel, fm, body)
        self.index.index_path(rel)
        return self.get(fm["id"])

    def capture(self, data: CaptureIn) -> dict:
        text = data.text.strip()
        title = (data.title or text.splitlines()[0])[:80].strip() or "Nota rapida"
        return self.create(DocumentIn(
            title=title, type=KType.note, section="12_INBOX", status="unprocessed",
            source="quick_capture", body=f"{text}\n",
        ))

    # -- update ----------------------------------------------------------------
    def _snapshot(self, doc_id: str, rel: str, raw: bytes, old_hash: str, reason: str | None,
                  new_hash: str | None = None, action: str = "update") -> None:
        stamp = f"{now_stamp()}-{self.device}"
        base = f"{HISTORY_DIR}/{slugify(doc_id, 120)}/{stamp}"
        self.vault.write_atomic(f"{base}.md", raw.decode("utf-8", errors="replace"))
        meta = {"saved_at": stamp[:15], "device": self.device, "action": action, "path": rel,
                "reason": reason or "", "previous_hash": old_hash, "new_hash": new_hash}
        self.vault.write_atomic(f"{base}.json", json.dumps(meta, indent=2, ensure_ascii=False))

    def update(self, doc_id: str, data: DocumentUpdate) -> dict:
        doc = self.index.get_by_id(doc_id)
        if not doc:
            raise NotFound(doc_id)
        rel = doc["path"]
        raw = self.vault.read_bytes(rel)
        _, current_hash = self.vault.read(rel)
        fm = dict(data.frontmatter)
        fm["id"] = doc_id  # identity is immutable
        fm["updated"] = today()
        fm.setdefault("created", doc.get("created") or today())
        fm.setdefault("schema_version", 1)
        if current_hash != data.base_hash:
            stamp = f"{now_stamp()}-{self.device}"
            copy = f"{CONFLICT_DIR}/{slugify(doc_id, 120)}-{stamp}.md"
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
        self._snapshot(doc_id, rel, raw, current_hash, data.change_reason, new_hash)
        self.vault.write_atomic(rel, new_text)
        self.index.index_path(rel)
        return self.get(doc_id)

    def trash(self, doc_id: str, reason: str | None = None) -> str:
        doc = self.index.get_by_id(doc_id)
        if not doc:
            raise NotFound(doc_id)
        rel = doc["path"]
        raw = self.vault.read_bytes(rel)
        self._snapshot(doc_id, rel, raw, doc["hash"], reason, None, action="trash")
        dest = f"{TRASH_DIR}/{now_stamp()}-{PurePosixPath(rel).name}"
        self.vault.move(rel, dest)
        self.index.remove_path(rel)
        return dest
