"""File storage engine: Markdown + YAML frontmatter on disk.

Rules enforced here:
* Every path handled is relative to the vault (POSIX separators) — never absolute.
* Writes are atomic (temporary file in the same folder + os.replace), so a
  synchronizer never picks up a half-written file.
* Files in folders starting with "_" or "." and dotfiles are internal
  (history, templates, trash, temporary files) and are not knowledge documents.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import os
import re
import secrets
import unicodedata
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Any

import yaml

from .schema import FIELD_ORDER

FM_RE = re.compile(r"\A---\s*\r?\n(.*?)\r?\n---\s*(?:\r?\n|\Z)", re.S)
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
CONFLICT_RE = re.compile(r"\.sync-conflict-\d{8}-\d{6}(-[A-Z0-9]+)?", re.I)


class StorageError(Exception):
    pass


@dataclass
class ParsedDoc:
    frontmatter: dict[str, Any]
    body: str
    error: str | None = None


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:32]


def slugify(text: str, max_len: int = 60) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    text = re.sub(r"[^a-zA-Z0-9]+", "-", text).strip("-").lower()
    return (text[:max_len].rstrip("-")) or "nota"


def new_id(title: str) -> str:
    """Stable, human-readable, collision-resistant identifier."""
    return f"{slugify(title, 48)}-{secrets.token_hex(3)}"


def today() -> str:
    return dt.date.today().isoformat()


def now_stamp() -> str:
    return dt.datetime.now().strftime("%Y%m%dT%H%M%S")


def _normalize(value: Any) -> Any:
    """YAML turns dates into date objects; keep everything as plain strings/lists."""
    if isinstance(value, (dt.date, dt.datetime)):
        return value.isoformat()
    if isinstance(value, list):
        return [_normalize(v) for v in value]
    if isinstance(value, dict):
        return {str(k): _normalize(v) for k, v in value.items()}
    return value


def parse(text: str) -> ParsedDoc:
    text = text.lstrip("﻿")
    m = FM_RE.match(text)
    if not m:
        return ParsedDoc({}, text, None)
    try:
        fm = yaml.safe_load(m.group(1)) or {}
        if not isinstance(fm, dict):
            return ParsedDoc({}, text, "Il frontmatter YAML non è una mappa chiave/valore")
    except yaml.YAMLError as e:
        return ParsedDoc({}, text[m.end():], f"Frontmatter YAML non valido: {e}")
    return ParsedDoc(_normalize(fm), text[m.end():], None)


def serialize(frontmatter: dict[str, Any], body: str) -> str:
    ordered = {k: frontmatter[k] for k in FIELD_ORDER if k in frontmatter and frontmatter[k] not in (None, "")}
    for k, v in frontmatter.items():
        if k not in ordered and v not in (None, ""):
            ordered[k] = v
    for k in ("created", "updated", "event_date"):  # plain YAML dates (Obsidian-friendly)
        v = ordered.get(k)
        if isinstance(v, str) and DATE_RE.match(v):
            ordered[k] = dt.date.fromisoformat(v)
    fm = yaml.safe_dump(ordered, sort_keys=False, allow_unicode=True, default_flow_style=False, width=1000)
    body = body.lstrip("\n")
    if not body.endswith("\n"):
        body += "\n"
    return f"---\n{fm}---\n\n{body}"


def is_internal(rel: str) -> bool:
    parts = PurePosixPath(rel).parts
    return any(p.startswith(("_", ".")) for p in parts)


def is_conflict_file(rel: str) -> bool:
    return bool(CONFLICT_RE.search(PurePosixPath(rel).name))


class Vault:
    def __init__(self, root: Path):
        self.root = root

    # -- paths ---------------------------------------------------------------
    def abs(self, rel: str) -> Path:
        p = (self.root / rel).resolve()
        if p != self.root and self.root not in p.parents:
            raise StorageError(f"Percorso fuori dalla vault: {rel}")
        return p

    def rel(self, p: Path) -> str:
        return p.resolve().relative_to(self.root).as_posix()

    def iter_markdown(self):
        """Yield (rel_path, stat) for every Markdown file, including internal ones."""
        for dirpath, dirnames, filenames in os.walk(self.root):
            dirnames[:] = [d for d in dirnames if d not in (".stversions", ".stfolder", ".git")]
            for name in filenames:
                if name.lower().endswith(".md"):
                    p = Path(dirpath) / name
                    try:
                        yield self.rel(p), p.stat()
                    except OSError:
                        continue

    def unique_path(self, folder: str, title: str) -> str:
        base = slugify(title)
        candidate = f"{folder}/{base}.md"
        n = 2
        while self.abs(candidate).exists():
            candidate = f"{folder}/{base}-{n}.md"
            n += 1
        return candidate

    # -- io ------------------------------------------------------------------
    def read_bytes(self, rel: str) -> bytes:
        return self.abs(rel).read_bytes()

    def read(self, rel: str) -> tuple[ParsedDoc, str]:
        raw = self.read_bytes(rel)
        return parse(raw.decode("utf-8", errors="replace")), sha(raw)

    def write_atomic(self, rel: str, text: str) -> str:
        target = self.abs(rel)
        target.parent.mkdir(parents=True, exist_ok=True)
        data = text.encode("utf-8")
        tmp = target.parent / f".{target.name}.{secrets.token_hex(4)}.tmp"
        try:
            with open(tmp, "wb") as f:
                f.write(data)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, target)
        finally:
            if tmp.exists():
                tmp.unlink(missing_ok=True)
        return sha(data)

    def write_doc(self, rel: str, frontmatter: dict, body: str) -> str:
        return self.write_atomic(rel, serialize(frontmatter, body))

    def move(self, rel: str, new_rel: str) -> None:
        src, dst = self.abs(rel), self.abs(new_rel)
        dst.parent.mkdir(parents=True, exist_ok=True)
        if dst.exists():
            raise StorageError(f"Esiste già: {new_rel}")
        os.replace(src, dst)
