"""Extra format extractors for the Ingestion Chamber (all offline, standard library only).

Every extractor takes the raw bytes and returns ``(body, warnings, info)``:
``body`` is the Markdown that becomes the document, ``warnings`` are shown to
the user before committing, ``info`` is technical metadata kept in the
frontmatter (``media`` field). Extractors never modify the original bytes:
the original file is always stored untouched in 99_ASSETS.

Optional local engines are used only when already installed, and never
downloaded automatically:
- OCR of images: ``pytesseract`` + ``Pillow`` (and the Tesseract program).
- Audio/video transcription: not run during import (it would block the
  request and needs a speech model). The file is archived with its metadata
  and the warning says so.
"""
from __future__ import annotations

import io
import json
import re
import struct
import wave
import zipfile
from html.parser import HTMLParser
from typing import Any, Optional
from xml.etree import ElementTree as ET

MAX_CODE_CHARS = 200_000
MAX_TABLE_ROWS = 300
MAX_SHEETS = 20

CODE_LANG = {
    ".py": "python", ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript", ".ts": "typescript",
    ".tsx": "tsx", ".jsx": "jsx", ".java": "java", ".kt": "kotlin", ".c": "c", ".h": "c", ".cpp": "cpp",
    ".hpp": "cpp", ".cc": "cpp", ".cs": "csharp", ".go": "go", ".rs": "rust", ".rb": "ruby", ".php": "php",
    ".swift": "swift", ".sh": "bash", ".bash": "bash", ".ps1": "powershell", ".bat": "batch", ".sql": "sql",
    ".css": "css", ".scss": "scss", ".yaml": "yaml", ".yml": "yaml", ".toml": "toml", ".ini": "ini",
    ".xml": "xml", ".lua": "lua", ".r": "r", ".m": "matlab", ".dart": "dart", ".vue": "vue",
    ".svelte": "svelte", ".gradle": "groovy", ".scala": "scala", ".pl": "perl", ".ex": "elixir",
    ".gd": "gdscript", ".glsl": "glsl", ".ipynb": "json",
}
IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
AUDIO_EXT = {".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac"}
VIDEO_EXT = {".mp4", ".mov", ".mkv", ".webm", ".avi"}


def _human(n: int) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return f"{n:.0f} {unit}" if unit == "B" else f"{n:.1f} {unit}"
        n /= 1024
    return str(n)


# -- HTML ---------------------------------------------------------------------------
class _HTMLToMarkdown(HTMLParser):
    BLOCK = {"p", "div", "section", "article", "header", "footer", "main", "blockquote", "tr", "table",
             "ul", "ol", "dl", "figure", "nav", "aside"}
    SKIP = {"script", "style", "noscript", "template", "svg", "head"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.title = ""
        self._in_title = False
        self._skip = 0
        self._pre = 0
        self._href: list[Optional[str]] = []
        self._link_text: list[list[str]] = []

    def _emit(self, s: str) -> None:
        if self._link_text:
            self._link_text[-1].append(s)
        else:
            self.out.append(s)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "title":
            self._in_title = True
        if tag in self.SKIP:
            self._skip += 1
            return
        if self._skip:
            return
        if re.fullmatch(r"h[1-6]", tag):
            self._emit("\n\n" + "#" * int(tag[1]) + " ")
        elif tag in self.BLOCK:
            self._emit("\n\n")
        elif tag == "br":
            self._emit("\n")
        elif tag == "li":
            self._emit("\n- ")
        elif tag == "pre":
            self._pre += 1
            self._emit("\n\n```\n")
        elif tag == "code" and not self._pre:
            self._emit("`")
        elif tag in ("strong", "b"):
            self._emit("**")
        elif tag in ("em", "i"):
            self._emit("*")
        elif tag in ("td", "th"):
            self._emit(" | ")
        elif tag == "a":
            href = a.get("href") or ""
            self._href.append(href if href.startswith(("http://", "https://", "mailto:")) else None)
            self._link_text.append([])
        elif tag == "img" and a.get("alt"):
            self._emit(f"[immagine: {a['alt']}]")

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        if tag in self.SKIP:
            self._skip = max(0, self._skip - 1)
            return
        if self._skip:
            return
        if re.fullmatch(r"h[1-6]", tag) or tag in self.BLOCK:
            self._emit("\n\n")
        elif tag == "pre":
            self._pre = max(0, self._pre - 1)
            self._emit("\n```\n\n")
        elif tag == "code" and not self._pre:
            self._emit("`")
        elif tag in ("strong", "b"):
            self._emit("**")
        elif tag in ("em", "i"):
            self._emit("*")
        elif tag == "a" and self._link_text:
            text = "".join(self._link_text.pop()).strip()
            href = self._href.pop() if self._href else None
            self._emit(f"[{text}]({href})" if href and text else text)

    def handle_data(self, data):
        if self._in_title:
            self.title += data
            return
        if self._skip:
            return
        self._emit(data if self._pre else re.sub(r"\s+", " ", data))


def extract_html(data: bytes, decode) -> tuple[str, list[str], dict, Optional[str]]:
    p = _HTMLToMarkdown()
    p.feed(decode(data))
    p.close()
    text = "".join(p.out)
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n[ \t]+", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    warnings = [] if text else ["La pagina non contiene testo leggibile."]
    return text, warnings, {"format": "html"}, (p.title.strip() or None)


# -- JSONL ------------------------------------------------------------------------------
def extract_jsonl(data: bytes, decode) -> tuple[str, list[str], dict]:
    rows, bad = [], 0
    for line in decode(data).splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            rows.append(json.loads(line))
        except ValueError:
            bad += 1
    warnings = [f"{bad} righe non sono JSON valido e sono state saltate."] if bad else []
    if not rows:
        raise ValueError("Il file JSONL non contiene righe valide.")
    body = f"{len(rows)} record.\n\n"
    keys: list[str] = []
    if all(isinstance(r, dict) for r in rows):
        for r in rows:
            for k in r:
                if k not in keys:
                    keys.append(k)
    flat = keys and len(keys) <= 10 and all(not isinstance(v, (dict, list)) for r in rows for v in r.values())
    if flat:
        table = [keys] + [[str(r.get(k, "")) for k in keys] for r in rows[:MAX_TABLE_ROWS]]
        body += "\n".join(markdown_table(table))
        if len(rows) > MAX_TABLE_ROWS:
            warnings.append(f"Mostrate le prime {MAX_TABLE_ROWS} righe; il file completo resta come allegato.")
    else:
        pretty = "\n".join(json.dumps(r, ensure_ascii=False) for r in rows)
        if len(pretty) > MAX_CODE_CHARS:
            pretty = pretty[:MAX_CODE_CHARS] + "\n…"
            warnings.append("File molto lungo: contenuto troncato, il file completo resta come allegato.")
        body += f"```json\n{pretty}\n```"
    return body, warnings, {"format": "jsonl", "records": len(rows), "fields": keys[:30]}


def markdown_table(rows: list[list[str]]) -> list[str]:
    width = max(len(r) for r in rows)
    norm = [[(c or "").replace("|", "\\|").replace("\n", " ").strip() for c in r] + [""] * (width - len(r))
            for r in rows]
    out = ["| " + " | ".join(norm[0]) + " |", "|" + "---|" * width]
    out += ["| " + " | ".join(r) + " |" for r in norm[1:]]
    return out


# -- XLSX ------------------------------------------------------------------------------
S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def _col_index(ref: str) -> int:
    n = 0
    for ch in re.match(r"[A-Z]+", ref).group(0):
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def extract_xlsx(data: bytes) -> tuple[str, list[str], dict]:
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise ValueError("File XLSX danneggiato o non valido.")
    names = set(z.namelist())
    shared: list[str] = []
    if "xl/sharedStrings.xml" in names:
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).iter(f"{S}si"):
            shared.append("".join(t.text or "" for t in si.iter(f"{S}t")))
    rels = {}
    if "xl/_rels/workbook.xml.rels" in names:
        for rel in ET.fromstring(z.read("xl/_rels/workbook.xml.rels")):
            target = rel.get("Target", "")
            rels[rel.get("Id")] = target.lstrip("/") if target.startswith("/") else "xl/" + target
    sheets = []
    if "xl/workbook.xml" in names:
        for sh in ET.fromstring(z.read("xl/workbook.xml")).iter(f"{S}sheet"):
            sheets.append((sh.get("name") or "Foglio", rels.get(sh.get(f"{R}id"), "")))
    warnings: list[str] = []
    parts: list[str] = []
    info_sheets = []
    for name, path in sheets[:MAX_SHEETS]:
        if path not in names:
            continue
        grid: list[list[str]] = []
        for row in ET.fromstring(z.read(path)).iter(f"{S}row"):
            cells: list[str] = []
            for c in row.iter(f"{S}c"):
                ref, t = c.get("r") or "", c.get("t")
                v = c.find(f"{S}v")
                if t == "s" and v is not None and (v.text or "").isdigit():
                    val = shared[int(v.text)] if int(v.text) < len(shared) else ""
                elif t == "inlineStr":
                    val = "".join(x.text or "" for x in c.iter(f"{S}t"))
                elif t == "b" and v is not None:
                    val = "VERO" if v.text == "1" else "FALSO"
                else:
                    val = (v.text if v is not None else "") or ""
                i = _col_index(ref) if ref else len(cells)
                cells.extend([""] * (i - len(cells) + 1))
                cells[i] = val
            if any(x.strip() for x in cells):
                grid.append(cells)
        info_sheets.append({"name": name, "rows": len(grid)})
        parts.append(f"## {name}\n")
        if not grid:
            parts.append("*(foglio vuoto)*\n")
            continue
        if len(grid) > MAX_TABLE_ROWS + 1:
            warnings.append(f"«{name}»: mostrate le prime {MAX_TABLE_ROWS} righe su {len(grid) - 1}.")
            grid = grid[: MAX_TABLE_ROWS + 1]
        parts.append("\n".join(markdown_table(grid)) + "\n")
    if len(sheets) > MAX_SHEETS:
        warnings.append(f"Il file ha {len(sheets)} fogli: importati i primi {MAX_SHEETS}.")
    if not parts:
        raise ValueError("Nessun foglio leggibile nel file XLSX.")
    return "\n".join(parts).strip(), warnings, {"format": "xlsx", "sheets": info_sheets}


# -- code ------------------------------------------------------------------------------
def extract_code(data: bytes, ext: str, decode) -> tuple[str, list[str], dict]:
    text = decode(data)
    lang = CODE_LANG.get(ext, "")
    warnings = []
    lines = text.count("\n") + 1
    if len(text) > MAX_CODE_CHARS:
        text = text[:MAX_CODE_CHARS] + "\n…"
        warnings.append("File molto lungo: codice troncato nel documento, il file completo resta come allegato.")
    fence = "````" if "```" in text else "```"
    return f"{fence}{lang}\n{text.rstrip()}\n{fence}", warnings, {"format": "code", "language": lang or ext.lstrip("."),
                                                                   "lines": lines}


# -- images ----------------------------------------------------------------------------
def image_size(data: bytes) -> Optional[tuple[int, int]]:
    """Width and height from the file header (PNG, GIF, JPEG, WEBP), without decoding."""
    try:
        if data[:8] == b"\x89PNG\r\n\x1a\n":
            return struct.unpack(">II", data[16:24])
        if data[:6] in (b"GIF87a", b"GIF89a"):
            return struct.unpack("<HH", data[6:10])
        if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            chunk = data[12:16]
            if chunk == b"VP8X":
                w = int.from_bytes(data[24:27], "little") + 1
                h = int.from_bytes(data[27:30], "little") + 1
                return w, h
            if chunk == b"VP8 ":
                w, h = struct.unpack("<HH", data[26:30])
                return w & 0x3FFF, h & 0x3FFF
            if chunk == b"VP8L":
                b = data[21:25]
                w = 1 + (((b[1] & 0x3F) << 8) | b[0])
                h = 1 + (((b[3] & 0xF) << 10) | (b[2] << 2) | ((b[1] & 0xC0) >> 6))
                return w, h
        if data[:2] == b"\xff\xd8":
            i = 2
            while i < len(data) - 9:
                if data[i] != 0xFF:
                    i += 1
                    continue
                marker = data[i + 1]
                if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                    h, w = struct.unpack(">HH", data[i + 5:i + 9])
                    return w, h
                seg = struct.unpack(">H", data[i + 2:i + 4])[0]
                i += 2 + seg
    except (struct.error, IndexError):
        return None
    return None


MAGIC = {".png": (b"\x89PNG",), ".jpg": (b"\xff\xd8",), ".jpeg": (b"\xff\xd8",), ".gif": (b"GIF8",),
         ".webp": (b"RIFF",), ".pdf": (b"%PDF",), ".zip": (b"PK",), ".docx": (b"PK",), ".xlsx": (b"PK",)}


def integrity(ext: str, data: bytes) -> Optional[str]:
    """A readable problem if the bytes do not look like the format the name says, else None."""
    sigs = MAGIC.get(ext)
    if sigs and not any(data.startswith(s) for s in sigs):
        return f"Il contenuto non corrisponde a un file {ext}: il file potrebbe essere danneggiato o rinominato."
    if ext in (".zip", ".docx", ".xlsx"):
        try:
            bad = zipfile.ZipFile(io.BytesIO(data)).testzip()
        except zipfile.BadZipFile:
            return "Archivio danneggiato: impossibile leggerlo."
        if bad:
            return f"Archivio danneggiato: il file interno «{bad}» non è leggibile."
    return None


def ocr_image(data: bytes) -> tuple[Optional[str], Optional[str]]:
    """(text, None) with local OCR, or (None, reason) when it is not available."""
    try:
        import pytesseract  # type: ignore
        from PIL import Image  # type: ignore
    except ImportError:
        return None, ("OCR non disponibile: per estrarre il testo dalle immagini installa Tesseract "
                      "e i pacchetti Python pytesseract e Pillow (vedi docs/SETUP.md).")
    try:
        text = pytesseract.image_to_string(Image.open(io.BytesIO(data)), lang="ita+eng")
    except Exception as e:  # noqa: BLE001 - engine missing or language pack missing
        return None, f"OCR non riuscito: {type(e).__name__}."
    return text.strip(), None


def extract_image(data: bytes, ext: str, ocr: bool = True) -> tuple[str, list[str], dict]:
    size = image_size(data)
    info: dict[str, Any] = {"format": ext.lstrip(".").replace("jpeg", "jpg"), "bytes": len(data)}
    if size:
        info["width"], info["height"] = size
    lines = [f"Immagine {info['format'].upper()}"
             + (f", {size[0]}×{size[1]} pixel" if size else "") + f", {_human(len(data))}."]
    warnings: list[str] = []
    if ocr:
        text, why = ocr_image(data)
        if text:
            lines += ["", "## Testo riconosciuto (OCR)", "", text]
            info["ocr"] = True
        elif why:
            warnings.append(why)
        else:
            lines += ["", "*Nessun testo riconosciuto nell'immagine.*"]
    return "\n".join(lines), warnings, info


def extract_svg(data: bytes, decode) -> tuple[str, list[str], dict, Optional[str]]:
    text = decode(data)
    title = None
    words: list[str] = []
    try:
        root = ET.fromstring(text)
        for el in root.iter():
            tag = el.tag.rsplit("}", 1)[-1]
            if tag == "title" and el.text and not title:
                title = el.text.strip()
            elif tag in ("desc", "text", "tspan") and el.text and el.text.strip():
                words.append(el.text.strip())
        w, h = root.get("width"), root.get("height")
    except ET.ParseError:
        return "Disegno vettoriale SVG (non leggibile come XML).", ["SVG non valido: archiviato così com'è."], \
            {"format": "svg"}, None
    body = [f"Disegno vettoriale SVG{f', {w}×{h}' if w and h else ''}."]
    if words:
        body += ["", "## Testo nel disegno", "", "\n".join(dict.fromkeys(words))]
    return "\n".join(body), [], {"format": "svg", "width": w, "height": h}, title


# -- audio / video -----------------------------------------------------------------------
def _wav_duration(data: bytes) -> Optional[float]:
    try:
        with wave.open(io.BytesIO(data)) as w:
            return w.getnframes() / float(w.getframerate())
    except (wave.Error, EOFError, ZeroDivisionError):
        return None


def extract_media(data: bytes, ext: str, kind: str) -> tuple[str, list[str], dict]:
    info: dict[str, Any] = {"format": ext.lstrip("."), "bytes": len(data)}
    if ext == ".wav":
        d = _wav_duration(data)
        if d:
            info["duration_s"] = round(d, 1)
    label = "Registrazione audio" if kind == "audio" else "Video"
    dur = f", durata {int(info['duration_s'] // 60)}:{int(info['duration_s'] % 60):02d}" if "duration_s" in info else ""
    body = f"{label} {info['format'].upper()}{dur}, {_human(len(data))}.\n\n*Trascrizione non ancora disponibile.*"
    warnings = ["Trascrizione automatica non eseguita: SELF CASTLE non include un modello di "
                "riconoscimento vocale. Il file originale viene archiviato: puoi aggiungere note o una "
                "trascrizione al documento in seguito."]
    return body, warnings, info
