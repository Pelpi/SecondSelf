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
import zipfile
from datetime import date
from pathlib import Path
from typing import Any
from xml.etree import ElementTree as ET

from .knowledge import TYPE_DEFAULT_SECTION, Knowledge
from .schema import SECTIONS, DocumentIn, ImportItem, KType
from .storage import parse, slugify

SUPPORTED = {".md": "markdown", ".markdown": "markdown", ".txt": "text", ".pdf": "pdf",
             ".docx": "docx", ".json": "json", ".csv": "csv"}
ASSET_KIND = {"pdf": "pdf", "docx": "documents", "json": "documents", "csv": "documents",
              "markdown": "documents", "text": "documents"}
MAX_BYTES = 50 * 1024 * 1024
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
    return "reference" if kind in ("pdf", "docx", "csv", "json") else "knowledge"


# -- importer ---------------------------------------------------------------------------------
class Importer:
    def __init__(self, knowledge: Knowledge, staging_dir: Path):
        self.k = knowledge
        self.staging = staging_dir
        self.staging.mkdir(parents=True, exist_ok=True)

    def _dir(self, token: str) -> Path:
        if not re.fullmatch(r"[a-f0-9]{24}", token or ""):
            raise ImportError_("Token di importazione non valido.")
        return self.staging / token

    def stage(self, filename: str, data: bytes) -> dict[str, Any]:
        name = Path(filename).name or "file"
        ext = Path(name).suffix.lower()
        kind = SUPPORTED.get(ext)
        if not kind:
            raise ImportError_(f"Formato non supportato: {ext or 'sconosciuto'} "
                               f"(supportati: {', '.join(sorted(SUPPORTED))}).")
        if len(data) > MAX_BYTES:
            raise ImportError_("File troppo grande (massimo 50 MB).")
        file_hash = hashlib.sha256(data).hexdigest()
        title, fm, warnings = Path(name).stem.replace("_", " ").replace("-", " ").strip(), {}, []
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
        else:
            body, warnings = extract_json(data)

        token = file_hash[:16] + secrets.token_hex(4)
        d = self.staging / token
        d.mkdir(parents=True, exist_ok=True)
        (d / "original").write_bytes(data)
        stype = guess_type(name, kind, str(fm.get("type") or "") or None)
        meta = {"token": token, "filename": name, "kind": kind, "size": len(data), "hash": file_hash,
                "title": title[:200] or name, "body": body, "frontmatter": fm, "warnings": warnings,
                "suggested_type": stype, "suggested_section": TYPE_DEFAULT_SECTION.get(stype, "03_KNOWLEDGE")}
        (d / "meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
        dup = self.k.index.find_by_source_hash(file_hash)
        return {**{k: v for k, v in meta.items() if k not in ("body", "frontmatter")},
                "preview": body[:4000], "chars": len(body),
                "keep_attachment_default": kind in ("pdf", "docx", "csv", "json"),
                "duplicate_of": {"id": dup["id"], "title": dup["title"]} if dup else None}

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
        # keep useful metadata of imported Markdown (never its id: a new identity is assigned)
        for k, v in (meta.get("frontmatter") or {}).items():
            if k not in ("id", "title", "type", "category", "tags", "created", "updated", "source",
                         "confidence", "schema_version", "related"):
                extra.setdefault(k, v)
        footer = [f"\n## Fonte\n", f"- Importato il {date.today().isoformat()} da `{meta['filename']}`"]
        if item.keep_attachment:
            asset = self._store_asset(meta, d / "original")
            extra["attachments"] = [asset]
            rel_link = posixpath.relpath(asset, item.section)
            footer.append(f"- File originale: [{meta['filename']}]({rel_link.replace(' ', '%20')})")
        body += "\n".join(footer) + "\n"
        doc = self.k.create(DocumentIn(
            title=item.title, type=item.type, section=item.section, category=item.category,
            source=f"import:{meta['filename']}", confidence=item.confidence, tags=item.tags,
            body=body, extra=extra,
        ), action="import", reason=f"Importato da {meta['filename']}")
        self.discard(item.token)
        return {"status": "imported", "doc": {"id": doc["id"], "title": doc["title"], "path": doc["path"]}}
