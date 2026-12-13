"""Import and extraction engine (works entirely offline).

Two steps:
1. `stage()`  — the uploaded file is stored in the per-device state folder
   (import_staging/<token>/), its text is extracted and a preview is returned.
   Nothing touches the vault yet.
2. `commit()` — the user-approved preview becomes a Markdown document; the
   original file is preserved in 99_ASSETS/<kind>/<year>/ when requested.

Duplicates are detected with the SHA-256 of the original file (`source_hash`
in the frontmatter), so importing the same file twice is refused by default.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import posixpath
import re
import secrets
import shutil
import time
import zipfile
from datetime import date
from pathlib import Path
from typing import Any, Optional
from xml.etree import ElementTree as ET

from . import extractors as ex
from .extractors import AUDIO_EXT, CODE_LANG, IMAGE_EXT, VIDEO_EXT
from .knowledge import TYPE_DEFAULT_SECTION, Knowledge
from .towers import TOWERS, normalize_key as normalize_tower, suggest as suggest_tower
from .schema import SECTIONS, DocumentIn, ImportItem, KType
from .storage import parse, slugify

SUPPORTED = {".md": "markdown", ".markdown": "markdown", ".txt": "text", ".pdf": "pdf",
             ".docx": "docx", ".json": "json", ".csv": "csv",
             ".html": "html", ".htm": "html", ".jsonl": "jsonl", ".ndjson": "jsonl", ".xlsx": "xlsx",
             ".svg": "svg"}
SUPPORTED.update({e: "image" for e in IMAGE_EXT})
SUPPORTED.update({e: "audio" for e in AUDIO_EXT})
SUPPORTED.update({e: "video" for e in VIDEO_EXT})
SUPPORTED.update({e: "code" for e in CODE_LANG if e not in SUPPORTED})
ARCHIVE_EXT = {".zip"}
ASSET_KIND = {"pdf": "pdf", "docx": "documents", "json": "documents", "csv": "documents",
              "markdown": "documents", "text": "documents", "html": "documents", "jsonl": "documents",
              "xlsx": "documents", "image": "images", "svg": "images", "audio": "audio", "video": "video",
              "code": "code"}
BINARY_KINDS = ("pdf", "docx", "xlsx", "image", "svg", "audio", "video")
MEDIA_KINDS = ("image", "svg", "audio", "video")       # the document *is* the original: always kept
MAX_BYTES = 50 * 1024 * 1024
MAX_MEDIA_BYTES = 300 * 1024 * 1024
MAX_ARCHIVE_ENTRIES = 2000
MAX_ARCHIVE_TOTAL = 1024 * 1024 * 1024
SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", "__MACOSX", ".idea", ".vscode", "dist",
             "build", ".next", "target", ".svn", ".hg"}
MAX_TABLE_ROWS = 300
MAX_CODE_CHARS = 200_000
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


class ImportError_(Exception):
    pass


# -- extractors -------------------------------------------------------------------------
def decode_text(data: bytes) -> str:
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace")


def extract_pdf(data: bytes) -> tuple[str, list[str]]:
    from pypdf import PdfReader
    warnings: list[str] = []
    try:
        reader = PdfReader(io.BytesIO(data))
    except Exception as e:  # pypdf raises many types on corrupt files
        raise ImportError_(f"PDF non leggibile: {e}")
    pages = []
    for i, page in enumerate(reader.pages, 1):
        try:
            text = (page.extract_text() or "").strip()
        except Exception:
            text = ""
            warnings.append(f"Pagina {i}: testo non estraibile.")
        if text:
            pages.append(f"<!-- pagina {i} -->\n{text}")
    if not pages:
        warnings.append("Nessun testo estraibile: probabilmente è una scansione (serve OCR, non disponibile offline).")
    return "\n\n".join(pages), warnings


def _docx_text(el) -> str:
    out = []
    for node in el.iter():
        if node.tag == W + "t":
            out.append(node.text or "")
        elif node.tag == W + "tab":
            out.append("\t")
        elif node.tag in (W + "br", W + "cr"):
            out.append("\n")
    return "".join(out).strip()


def extract_docx(data: bytes) -> tuple[str, list[str]]:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            xml = z.read("word/document.xml")
    except (zipfile.BadZipFile, KeyError) as e:
        raise ImportError_(f"DOCX non valido: {e}")
    if b"<!DOCTYPE" in xml[:2048].upper() or b"<!ENTITY" in xml.upper():
        raise ImportError_("DOCX rifiutato: contiene dichiarazioni XML non ammesse.")
    body = ET.fromstring(xml).find(W + "body")
    lines: list[str] = []
    for el in list(body) if body is not None else []:
        if el.tag == W + "p":
            text = _docx_text(el)
            if not text:
                lines.append("")
                continue
            style = el.find(f"{W}pPr/{W}pStyle")
            sval = (style.get(W + "val") if style is not None else "") or ""
            m = re.match(r"(?i)heading\s*(\d)|titolo\s*(\d)", sval)
            if sval.lower() == "title":
                lines.append(f"# {text}")
            elif m:
                lines.append("#" * min(6, int(m.group(1) or m.group(2)) + 1) + " " + text)
            elif el.find(f"{W}pPr/{W}numPr") is not None:
                lines.append(f"- {text}")
            else:
                lines.append(text)
            lines.append("")
        elif el.tag == W + "tbl":
            rows = [[_docx_text(c).replace("|", "\\|").replace("\n", " ") for c in r.findall(W + "tc")]
                    for r in el.findall(W + "tr")]
            if rows:
                lines.extend(markdown_table(rows))
                lines.append("")
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
    return text, ([] if text else ["Il documento non contiene testo."])


def markdown_table(rows: list[list[str]]) -> list[str]:
    width = max(len(r) for r in rows)
    rows = [r + [""] * (width - len(r)) for r in rows]
    out = ["| " + " | ".join(rows[0]) + " |", "|" + "---|" * width]
    out += ["| " + " | ".join(r) + " |" for r in rows[1:]]
    return out


def extract_csv(data: bytes) -> tuple[str, list[str]]:
    text = decode_text(data)
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    rows = [[c.replace("|", "\\|").replace("\n", " ").strip() for c in r] for r in csv.reader(io.StringIO(text), dialect)]
    rows = [r for r in rows if any(r)]
    if not rows:
        return "", ["File CSV vuoto."]
    warnings = []
    if len(rows) > MAX_TABLE_ROWS + 1:
        warnings.append(f"Mostrate le prime {MAX_TABLE_ROWS} righe su {len(rows) - 1}: il file completo resta come allegato.")
        rows = rows[: MAX_TABLE_ROWS + 1]
    return "\n".join(markdown_table(rows)), warnings


def extract_json(data: bytes) -> tuple[str, list[str]]:
    text = decode_text(data)
    try:
        pretty = json.dumps(json.loads(text), indent=2, ensure_ascii=False)
    except ValueError as e:
        raise ImportError_(f"JSON non valido: {e}")
    warnings = []
    if len(pretty) > MAX_CODE_CHARS:
        pretty = pretty[:MAX_CODE_CHARS] + "\n…"
        warnings.append("JSON molto lungo: contenuto troncato nel documento, il file completo resta come allegato.")
    return f"```json\n{pretty}\n```", warnings


def guess_type(filename: str, kind: str, fm_type: str | None) -> str:
    if fm_type and fm_type.lower() in KType.__members__:
        return fm_type.lower()
    n = filename.lower()
    for words, t in ((("progett", "project"), "project"), (("idea", "idee"), "idea"),
                     (("decision", "decisione"), "decision"), (("cv", "curriculum", "resume"), "experience"),
                     (("obiettiv", "goal"), "goal"), (("diario", "journal"), "experience")):
        if any(w in n for w in words):
            return t
    return "reference" if kind in ("pdf", "docx", "csv", "json", "jsonl", "xlsx", "html", "code") + MEDIA_KINDS \
        else "knowledge"


def skipped_path(path: str) -> bool:
    """Paths never imported from folders, repositories or archives (VCS data, dependencies, hidden files)."""
    parts = [p for p in path.replace("\\", "/").split("/") if p]
    return any(p in SKIP_DIRS for p in parts[:-1]) or (bool(parts) and parts[-1].startswith("."))


# -- importer ---------------------------------------------------------------------------------
class Importer:
    def __init__(self, knowledge: Knowledge, staging_dir: Path):
        self.k = knowledge
        self.staging = staging_dir
        self.staging.mkdir(parents=True, exist_ok=True)
        self.castle = None          # set by the runtime: buildings added by the user

    def _resolve_building(self, value) -> Optional[str]:
        key = normalize_tower(value)
        if key:
            return key
        if self.castle is not None:
            raw = str(value or "").strip()
            if raw in self.castle.rules()["slugs"]:
                return raw
        return None

    def _suggest(self, filename: str, body: str, kind: str, stype) -> dict:
        """The four towers' rule, unless a building added by the user fits better."""
        base = suggest_tower(filename, body, kind, stype)
        if self.castle is not None:
            try:
                custom = self.castle.suggest_structure(filename, body)
            except Exception:
                custom = None
            if custom and (base["origin"] != "keywords" or custom["score"] > max(base.get("scores", {}).values() or [0])):
                return custom
        if base["origin"] == "default" and self.castle is not None:
            base = {**base, "reason": base["reason"] + " Nessuna sezione corrisponde: puoi costruirne una nuova "
                                                       "nel Laboratorio dell'Architetto."}
        return base

    def _dir(self, token: str) -> Path:
        if not re.fullmatch(r"[a-f0-9]{24}", token or ""):
            raise ImportError_("Token di importazione non valido.")
        return self.staging / token

    def stage(self, filename: str, data: bytes) -> dict[str, Any]:
        """Stage one file. `filename` may contain a relative folder path (folder or archive import)."""
        origin = filename.replace("\\", "/").strip("/")
        name = Path(origin).name or "file"
        ext = Path(name).suffix.lower()
        kind = SUPPORTED.get(ext)
        if not kind:
            raise ImportError_(f"Formato non supportato: {ext or 'sconosciuto'}.")
        limit = MAX_MEDIA_BYTES if kind in ("audio", "video") else MAX_BYTES
        if len(data) > limit:
            raise ImportError_(f"File troppo grande (massimo {limit // (1024 * 1024)} MB).")
        if not data:
            raise ImportError_("Il file è vuoto.")
        problem = ex.integrity(ext, data)
        if problem:
            raise ImportError_(problem)
        file_hash = hashlib.sha256(data).hexdigest()
        title, fm, warnings, info = Path(name).stem.replace("_", " ").replace("-", " ").strip(), {}, [], {}
        try:
            if kind == "markdown":
                parsed = parse(decode_text(data))
                fm, body = parsed.frontmatter, parsed.body
                if parsed.error:
                    warnings.append(parsed.error)
                h1 = re.search(r"^#\s+(.+)$", body, re.M)
                title = str(fm.get("title") or (h1.group(1) if h1 else title))
            elif kind == "text":
                body = decode_text(data)
            elif kind == "pdf":
                body, warnings = extract_pdf(data)
            elif kind == "docx":
                body, warnings = extract_docx(data)
                h1 = re.search(r"^#\s+(.+)$", body, re.M)
                title = h1.group(1) if h1 else title
            elif kind == "csv":
                body, warnings = extract_csv(data)
            elif kind == "json":
                body, warnings = extract_json(data)
            elif kind == "html":
                body, warnings, info, page_title = ex.extract_html(data, decode_text)
                title = page_title or title
            elif kind == "jsonl":
                body, warnings, info = ex.extract_jsonl(data, decode_text)
            elif kind == "xlsx":
                body, warnings, info = ex.extract_xlsx(data)
            elif kind == "code":
                body, warnings, info = ex.extract_code(data, ext, decode_text)
                title = name
            elif kind == "image":
                body, warnings, info = ex.extract_image(data, ext)
            elif kind == "svg":
                body, warnings, info, svg_title = ex.extract_svg(data, decode_text)
                title = svg_title or title
            else:
                body, warnings, info = ex.extract_media(data, ext, kind)
        except ValueError as e:
            raise ImportError_(str(e))

        token = file_hash[:16] + secrets.token_hex(4)
        d = self.staging / token
        d.mkdir(parents=True, exist_ok=True)
        (d / "original").write_bytes(data)
        stype = guess_type(name, kind, str(fm.get("type") or "") or None)
        tower = self._suggest(origin, body if kind not in MEDIA_KINDS else "", kind, stype)
        explicit = self._resolve_building(fm.get("tower"))
        if explicit:
            tower = {"tower": explicit, "origin": "explicit", "reason": "Il file indica già la torre nei metadati."}
        meta = {"token": token, "filename": name, "origin_path": origin if origin != name else None,
                "kind": kind, "size": len(data), "hash": file_hash, "staged_at": time.time(),
                "title": title[:200] or name, "body": body, "frontmatter": fm, "warnings": warnings, "info": info,
                "suggested_type": stype, "suggested_section": TYPE_DEFAULT_SECTION.get(stype, "03_KNOWLEDGE"),
                "suggested_tower": tower}
        (d / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
        return self._public(meta)

    def _public(self, meta: dict) -> dict[str, Any]:
        dup = self.k.index.find_by_source_hash(meta["hash"])
        body = meta["body"]
        return {**{k: v for k, v in meta.items() if k not in ("body", "frontmatter")},
                "preview": body[:4000], "chars": len(body),
                "keep_attachment_default": meta["kind"] in BINARY_KINDS + ("csv", "json", "jsonl", "html", "code"),
                "keep_attachment_required": meta["kind"] in MEDIA_KINDS,
                "duplicate_of": {"id": dup["id"], "title": dup["title"]} if dup else None}

    def stage_archive(self, filename: str, data: bytes) -> list[dict[str, Any]]:
        """Expand a ZIP archive and stage every supported file inside it, with safety limits.

        The archive itself is never written to the vault; each extracted file keeps its
        path inside the archive as `origin_path`."""
        problem = ex.integrity(".zip", data)
        if problem:
            raise ImportError_(problem)
        z = zipfile.ZipFile(io.BytesIO(data))
        infos = [i for i in z.infolist() if not i.is_dir()]
        if len(infos) > MAX_ARCHIVE_ENTRIES:
            raise ImportError_(f"Archivio con troppi file ({len(infos)}; massimo {MAX_ARCHIVE_ENTRIES}).")
        if sum(i.file_size for i in infos) > MAX_ARCHIVE_TOTAL:
            raise ImportError_("Archivio troppo grande una volta estratto (massimo 1 GB).")
        base = Path(filename).stem
        out: list[dict[str, Any]] = []
        for i in infos:
            inner = i.filename.replace("\\", "/")
            label = f"{base}/{inner}"
            if inner.startswith("/") or ".." in inner.split("/"):
                out.append({"ok": False, "filename": label, "error": "Percorso non sicuro: ignorato."})
                continue
            if skipped_path(inner):
                continue
            ext = Path(inner).suffix.lower()
            if ext in ARCHIVE_EXT:
                out.append({"ok": False, "filename": label, "error": "Archivi annidati non vengono estratti."})
                continue
            if ext not in SUPPORTED:
                out.append({"ok": False, "filename": label, "error": f"Formato non supportato: {ext or 'nessuna estensione'}."})
                continue
            if i.file_size > MAX_MEDIA_BYTES or (i.compress_size and i.file_size / i.compress_size > 200):
                out.append({"ok": False, "filename": label, "error": "File sospetto o troppo grande: ignorato."})
                continue
            try:
                out.append({"ok": True, **self.stage(label, z.read(i))})
            except ImportError_ as e:
                out.append({"ok": False, "filename": label, "error": str(e)})
        return out

    def pending(self) -> list[dict[str, Any]]:
        """Files staged but not yet committed or discarded (e.g. after an interruption): resumable."""
        items = []
        for meta_file in self.staging.glob("*/meta.json"):
            try:
                meta = json.loads(meta_file.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if not (meta_file.parent / "original").exists():
                continue
            meta.setdefault("staged_at", meta_file.stat().st_mtime)
            meta.setdefault("suggested_tower", self._suggest(meta.get("filename", ""), meta.get("body", ""),
                                                             meta.get("kind", ""), meta.get("suggested_type")))
            items.append({"ok": True, **self._public(meta)})
        return sorted(items, key=lambda m: m.get("staged_at") or 0)

    def text_for(self, token: str) -> dict[str, Any]:
        """Staged text (for an optional AI classification through the privacy guard)."""
        d = self._dir(token)
        if not (d / "meta.json").exists():
            raise ImportError_("Anteprima scaduta o già importata: ricarica il file.")
        return json.loads((d / "meta.json").read_text(encoding="utf-8"))

    def discard(self, token: str) -> None:
        shutil.rmtree(self._dir(token), ignore_errors=True)

    def _store_asset(self, meta: dict, src: Path) -> str:
        kind_dir = ASSET_KIND.get(meta["kind"], "other")
        stem, ext = os.path.splitext(meta["filename"])
        rel = f"99_ASSETS/{kind_dir}/{date.today().year}/{meta['hash'][:8]}-{slugify(stem, 60)}{ext.lower()}"
        dest = self.k.vault.abs(rel)
        if not dest.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            tmp = dest.parent / f".{dest.name}.{secrets.token_hex(4)}.tmp"
            shutil.copyfile(src, tmp)
            os.replace(tmp, dest)
        return rel

    def commit(self, item: ImportItem) -> dict[str, Any]:
        d = self._dir(item.token)
        if not (d / "meta.json").exists():
            raise ImportError_("Anteprima scaduta o già importata: ricarica il file.")
        meta = json.loads((d / "meta.json").read_text(encoding="utf-8"))
        if item.section not in SECTIONS:
            raise ImportError_(f"Sezione sconosciuta: {item.section}")
        dup = self.k.index.find_by_source_hash(meta["hash"])
        if dup and not item.allow_duplicate:
            return {"status": "duplicate", "doc": {"id": dup["id"], "title": dup["title"]}}

        body = meta["body"].rstrip() + "\n"
        extra: dict[str, Any] = {"source_hash": meta["hash"], "original_filename": meta["filename"]}
        if meta.get("origin_path"):
            extra["original_path"] = meta["origin_path"]
        tower = self._resolve_building(item.tower) if item.tower else None
        if item.tower and not tower:
            raise ImportError_(f"Edificio sconosciuto: {item.tower}")
        if tower:
            extra["tower"] = tower
        if meta.get("info"):
            extra["media"] = meta["info"]
        # keep useful metadata of imported Markdown (never its id: a new identity is assigned)
        for k, v in (meta.get("frontmatter") or {}).items():
            if k not in ("id", "title", "type", "category", "tags", "created", "updated", "source",
                         "confidence", "schema_version", "related", "tower"):
                extra.setdefault(k, v)
        footer = [f"\n## Fonte\n", f"- Importato il {date.today().isoformat()} da `{meta['filename']}`"]
        if item.keep_attachment or meta["kind"] in MEDIA_KINDS:
            asset = self._store_asset(meta, d / "original")
            extra["attachments"] = [asset]
            rel_link = posixpath.relpath(asset, item.section)
            if meta["kind"] in ("image", "svg"):
                body = f"![{meta['filename']}]({rel_link.replace(' ', '%20')})\n\n" + body
            footer.append(f"- File originale: [{meta['filename']}]({rel_link.replace(' ', '%20')})")
        body += "\n".join(footer) + "\n"
        doc = self.k.create(DocumentIn(
            title=item.title, type=item.type, section=item.section, category=item.category,
            source=f"import:{meta['filename']}", confidence=item.confidence, tags=item.tags,
            body=body, extra=extra,
        ), action="import", reason=f"Importato da {meta['filename']}")
        self.discard(item.token)
        return {"status": "imported", "doc": {"id": doc["id"], "title": doc["title"], "path": doc["path"]}}
