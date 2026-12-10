"""Heading-aware chunking of Markdown documents.

Chunks follow the structure the author gave the text: a chunk never crosses a
heading, paragraphs are kept whole when possible, and only a paragraph that is too
long on its own is split, at sentence boundaries. Each chunk carries the context it
needs to be understood out of its document (title, heading path, type, tags,
source, date), which is used for embedding and shown with the citation.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

TARGET = 1100     # preferred chunk size (characters)
MAX = 1600        # hard limit for one chunk
MIN = 220         # small trailing pieces are merged into the previous chunk

HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")
FENCE = re.compile(r"^\s*(```|~~~)")
SENTENCE = re.compile(r"(?<=[.!?;:])\s+(?=[A-ZÀ-Ý0-9\"«(\[])")


@dataclass
class Chunk:
    ordinal: int
    heading: str          # "Sezione > Sottosezione" (empty before the first heading)
    text: str
    start_line: int       # 0-based, inclusive, relative to the body
    end_line: int


def _blocks(lines: list[str]):
    """Yield (heading_path, start, end, text) for paragraph-level blocks."""
    path: list[tuple[int, str]] = []
    buf: list[str] = []
    start = 0
    in_fence = False

    def flush(end: int):
        nonlocal buf
        text = "\n".join(buf).strip()
        if text:
            yield (" > ".join(h for _, h in path), start, end, text)
        buf = []

    for i, line in enumerate(lines):
        if FENCE.match(line):
            in_fence = not in_fence
        m = None if in_fence else HEADING.match(line)
        if m:
            yield from flush(i - 1)
            level = len(m.group(1))
            path = [p for p in path if p[0] < level] + [(level, m.group(2).strip())]
            start = i + 1
            continue
        if not in_fence and not line.strip():
            yield from flush(i - 1)
            start = i + 1
            continue
        if not buf:
            start = i
        buf.append(line)
    yield from flush(len(lines) - 1)


def _split_long(text: str) -> list[str]:
    if len(text) <= MAX:
        return [text]
    parts, cur = [], ""
    for s in SENTENCE.split(text):
        if len(s) > MAX:  # no sentence boundary: hard wrap on whitespace
            for i in range(0, len(s), TARGET):
                parts.append(s[i:i + TARGET])
            continue
        if cur and len(cur) + len(s) + 1 > TARGET:
            parts.append(cur)
            cur = s
        else:
            cur = f"{cur} {s}".strip()
    if cur:
        parts.append(cur)
    return parts


def chunk_markdown(body: str) -> list[Chunk]:
    lines = body.splitlines()
    out: list[Chunk] = []
    cur_head, cur_text, cur_start, cur_end = None, "", 0, 0

    def emit():
        nonlocal cur_text
        if cur_text.strip():
            out.append(Chunk(len(out), cur_head or "", cur_text.strip(), cur_start, cur_end))
        cur_text = ""

    for head, s, e, text in _blocks(lines):
        for piece in _split_long(text):
            same_section = head == cur_head
            if cur_text and (not same_section or len(cur_text) + len(piece) + 2 > TARGET):
                if same_section and len(piece) < MIN and len(cur_text) + len(piece) + 2 <= MAX:
                    cur_text += "\n\n" + piece
                    cur_end = e
                    continue
                emit()
            if not cur_text:
                cur_head, cur_start = head, s
            cur_text = f"{cur_text}\n\n{piece}" if cur_text else piece
            cur_end = e
    emit()
    # merge a tiny last chunk of a section into its predecessor
    merged: list[Chunk] = []
    for c in out:
        if merged and len(c.text) < MIN and merged[-1].heading == c.heading and len(merged[-1].text) + len(c.text) <= MAX:
            prev = merged[-1]
            merged[-1] = Chunk(prev.ordinal, prev.heading, prev.text + "\n\n" + c.text, prev.start_line, c.end_line)
        else:
            merged.append(Chunk(len(merged), c.heading, c.text, c.start_line, c.end_line))
    return merged


def context_line(doc: dict, heading: str) -> str:
    """Metadata header stored with each chunk (used for embedding and display)."""
    parts = [f"Titolo: {doc.get('title', '')}"]
    if heading:
        parts.append(f"Sezione: {heading}")
    if doc.get("type"):
        parts.append(f"Tipo: {doc['type']}")
    tags = doc.get("tags")
    if tags:
        parts.append("Tag: " + (", ".join(tags) if isinstance(tags, list) else str(tags)))
    if doc.get("event_date") or doc.get("created"):
        parts.append(f"Data: {doc.get('event_date') or doc.get('created')}")
    if doc.get("source"):
        parts.append(f"Fonte: {doc['source']}")
    return " | ".join(parts)
