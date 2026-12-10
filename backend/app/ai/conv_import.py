"""Conversation import: one parser per platform, one normalised representation.

Supported inputs (each verified against the structure the platform documents or
exports; formats change, so unknown shapes are reported, not guessed):

* ChatGPT  — `conversations.json` from "Export data": a list of conversations with a
  `mapping` tree; the active branch is followed from `current_node` to the root.
* Claude   — `conversations.json` from the claude.ai data export: a list with
  `uuid`, `name`, `chat_messages` (`sender`: human/assistant, `text` or `content`).
* Gemini   — Google Takeout "My Activity" JSON for Gemini Apps. Takeout exports
  single prompt/response activities without conversation ids: they are grouped by
  calendar day, and the conversation id is left empty.
* Generic JSON — `[{role, content}]` or `{"messages": [...]}`.
* Markdown / text — lines that start with a speaker label (User:, Utente:, You:,
  Human:, Assistant:, ChatGPT:, Claude:, Gemini:, or "## User" headings).

Nothing is invented: a missing timestamp stays empty, unknown speakers are
labelled as such, non-text parts are marked as omitted.
"""
from __future__ import annotations

import html
import json
import re
from datetime import datetime, timezone
from typing import Any, Optional

ROLE_LABEL = {"user": "Utente", "assistant": "Assistente", "system": "Sistema", "tool": "Strumento", "unknown": "Sconosciuto"}
PLATFORM_LABEL = {"chatgpt": "ChatGPT", "claude": "Claude", "gemini": "Gemini", "generic": "Conversazione",
                  "markdown": "Conversazione"}


def _ts(v: Any) -> Optional[str]:
    """Normalise a timestamp to ISO-8601 (UTC) or None. Never invents a value."""
    if v in (None, "", 0):
        return None
    try:
        if isinstance(v, (int, float)):
            return datetime.fromtimestamp(float(v), tz=timezone.utc).isoformat(timespec="seconds")
        s = str(v).strip().replace("Z", "+00:00")
        return datetime.fromisoformat(s).astimezone(timezone.utc).isoformat(timespec="seconds")
    except (ValueError, OSError, OverflowError):
        return None


def _conv(platform: str, cid: Optional[str], title: str, created, updated, messages: list[dict],
          warnings: Optional[list[str]] = None) -> dict:
    msgs = [m for m in messages if (m.get("text") or "").strip()]
    created = _ts(created) or next((m["timestamp"] for m in msgs if m.get("timestamp")), None)
    updated = _ts(updated) or next((m["timestamp"] for m in reversed(msgs) if m.get("timestamp")), None)
    return {"platform": platform, "conversation_id": cid, "title": (title or "").strip() or "Conversazione senza titolo",
            "created": created, "updated": updated, "messages": msgs, "warnings": warnings or []}


# -- ChatGPT -----------------------------------------------------------------------------
def _chatgpt_text(content: dict) -> tuple[str, bool]:
    if not isinstance(content, dict):
        return "", False
    omitted = False
    parts = []
    if content.get("content_type") in ("text", "multimodal_text"):
        for p in content.get("parts") or []:
            if isinstance(p, str):
                parts.append(p)
            else:
                omitted = True
    elif content.get("content_type") == "code":
        parts.append("```\n" + str(content.get("text", "")) + "\n```")
    elif content.get("text"):
        parts.append(str(content["text"]))
    elif content.get("parts"):
        omitted = True
    return "\n".join(parts).strip(), omitted


def parse_chatgpt(data: list) -> list[dict]:
    out = []
    for conv in data:
        mapping = conv.get("mapping") or {}
        node = conv.get("current_node")
        chain = []
        seen = set()
        while node and node in mapping and node not in seen:
            seen.add(node)
            chain.append(mapping[node])
            node = mapping[node].get("parent")
        if not chain:  # no current_node: fall back to timestamp order of all messages
            chain = sorted(mapping.values(), key=lambda n: ((n.get("message") or {}).get("create_time") or 0), reverse=True)
        msgs, omitted = [], 0
        for n in reversed(chain):
            m = n.get("message")
            if not m:
                continue
            role = (m.get("author") or {}).get("role", "unknown")
            if role == "system" or (m.get("metadata") or {}).get("is_visually_hidden_from_conversation"):
                continue
            text, om = _chatgpt_text(m.get("content") or {})
            omitted += int(om)
            if om and not text:
                text = "[contenuto non testuale omesso]"
            msgs.append({"role": role if role in ROLE_LABEL else "unknown", "author_label": None,
                         "text": text, "timestamp": _ts(m.get("create_time"))})
        warn = [f"{omitted} parti non testuali (immagini, file) omesse."] if omitted else []
        out.append(_conv("chatgpt", conv.get("conversation_id") or conv.get("id"), conv.get("title", ""),
                         conv.get("create_time"), conv.get("update_time"), msgs, warn))
    return out


# -- Claude --------------------------------------------------------------------------------
def parse_claude(data: list) -> list[dict]:
    out = []
    for conv in data:
        msgs = []
        for m in conv.get("chat_messages") or []:
            sender = m.get("sender")
            role = {"human": "user", "assistant": "assistant"}.get(sender, "unknown")
            text = m.get("text") or ""
            if not text and isinstance(m.get("content"), list):
                text = "\n".join(c.get("text", "") for c in m["content"] if isinstance(c, dict) and c.get("type") == "text")
            files = len(m.get("attachments") or []) + len(m.get("files") or [])
            if files:
                text = (text + f"\n\n[{files} allegati non inclusi nell'esportazione]").strip()
            msgs.append({"role": role, "author_label": None, "text": text.strip(), "timestamp": _ts(m.get("created_at"))})
        out.append(_conv("claude", conv.get("uuid"), conv.get("name", ""), conv.get("created_at"),
                         conv.get("updated_at"), msgs))
    return out


# -- Gemini (Takeout My Activity) -------------------------------------------------------------------
def _strip_html(s: str) -> str:
    s = re.sub(r"<br\s*/?>|</p>|</li>|</h\d>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    return re.sub(r"\n{3,}", "\n\n", html.unescape(s)).strip()


def parse_gemini(data: list) -> list[dict]:
    by_day: dict[str, list[dict]] = {}
    for a in data:
        title = a.get("title") or ""
        prompt = re.sub(r"^(Prompted|Hai chiesto|Richiesta)\s*", "", title).strip()
        resp = ""
        for item in a.get("safeHtmlItem") or []:
            if isinstance(item, dict) and item.get("html"):
                resp += _strip_html(item["html"]) + "\n"
        ts = _ts(a.get("time"))
        day = (ts or "")[:10] or "senza-data"
        by_day.setdefault(day, [])
        if prompt:
            by_day[day].append({"role": "user", "author_label": None, "text": prompt, "timestamp": ts})
        if resp.strip():
            by_day[day].append({"role": "assistant", "author_label": None, "text": resp.strip(), "timestamp": ts})
    out = []
    for day, msgs in sorted(by_day.items()):
        msgs.sort(key=lambda m: m["timestamp"] or "")
        out.append(_conv("gemini", None, f"Attività Gemini del {day}" if day != "senza-data" else "Attività Gemini senza data",
                         None, None, msgs,
                         ["Google Takeout non esporta gli identificativi delle conversazioni: le attività sono "
                          "raggruppate per giorno."]))
    return out


# -- generic -----------------------------------------------------------------------------------------
def parse_generic_json(data: Any) -> list[dict]:
    convs = data if isinstance(data, list) and data and isinstance(data[0], dict) and "messages" in data[0] else [data]
    out = []
    for c in convs:
        msgs_raw = c.get("messages") if isinstance(c, dict) else c
        if not isinstance(msgs_raw, list):
            continue
        msgs = []
        for m in msgs_raw:
            if not isinstance(m, dict):
                continue
            role = str(m.get("role") or m.get("author") or m.get("sender") or "unknown").lower()
            role = {"human": "user", "ai": "assistant", "model": "assistant", "bot": "assistant"}.get(role, role)
            content = m.get("content") if m.get("content") is not None else m.get("text", "")
            if isinstance(content, list):
                content = "\n".join(p.get("text", "") if isinstance(p, dict) else str(p) for p in content)
            msgs.append({"role": role if role in ROLE_LABEL else "unknown", "author_label": None,
                         "text": str(content).strip(), "timestamp": _ts(m.get("timestamp") or m.get("created_at"))})
        title = c.get("title", "") if isinstance(c, dict) else ""
        cid = (c.get("id") or c.get("conversation_id")) if isinstance(c, dict) else None
        out.append(_conv("generic", cid, title, c.get("created_at") if isinstance(c, dict) else None, None, msgs))
    return out


_WORDS = r"(user|utente|you|tu|io|human|me|assistant|assistente|ai|chatgpt|gpt|claude|gemini|bard|model)"
SPEAKER = re.compile(r"^\s*(?:#{1,4}\s*)?(?:\*\*)?" + _WORDS + r"(?:\*\*)?\s*[:：]\s*(?:\*\*)?\s*(.*)$", re.I)
SPEAKER_HEADING = re.compile(r"^\s*#{1,4}\s*" + _WORDS + r"\s*$", re.I)
USER_WORDS = {"user", "utente", "you", "tu", "io", "human", "me"}


def parse_markdown(text: str, title: str = "") -> list[dict]:
    msgs: list[dict] = []
    cur: Optional[dict] = None
    lines = text.splitlines()
    first_heading = next((l.lstrip("# ").strip() for l in lines if l.startswith("# ")), "")
    for line in lines:
        m = SPEAKER.match(line) or SPEAKER_HEADING.match(line)
        if m:
            word = m.group(1).lower()
            role = "user" if word in USER_WORDS else "assistant"
            label = m.group(1) if word not in ("user", "assistant", "utente", "assistente") else None
            cur = {"role": role, "author_label": label, "text": (m.group(2) if m.re is SPEAKER else "").strip(), "timestamp": None}
            msgs.append(cur)
        elif cur is not None:
            cur["text"] += "\n" + line
        elif line.strip() and not line.startswith("# "):
            cur = {"role": "unknown", "author_label": None, "text": line, "timestamp": None}
            msgs.append(cur)
    for m in msgs:
        m["text"] = m["text"].strip()
    warn = [] if any(m["role"] != "unknown" for m in msgs) else [
        "Nessun interlocutore riconosciuto: il testo è importato come un unico blocco."]
    return [_conv("markdown", None, first_heading or title, None, None, msgs, warn)]


def detect_and_parse(filename: str, raw: bytes) -> tuple[str, list[dict]]:
    text = raw.decode("utf-8-sig", errors="replace")
    if filename.lower().endswith((".md", ".markdown", ".txt")):
        return "markdown", parse_markdown(text, filename.rsplit(".", 1)[0])
    try:
        data = json.loads(text)
    except ValueError:
        return "markdown", parse_markdown(text, filename.rsplit(".", 1)[0])
    if isinstance(data, list) and data and isinstance(data[0], dict):
        first = data[0]
        if "mapping" in first:
            return "chatgpt", parse_chatgpt(data)
        if "chat_messages" in first:
            return "claude", parse_claude(data)
        if "header" in first and ("Gemini" in str(first.get("header")) or "Bard" in str(first.get("header"))):
            return "gemini", parse_gemini([a for a in data if "Gemini" in str(a.get("header")) or "Bard" in str(a.get("header"))])
        if "role" in first or "messages" in first:
            return "generic", parse_generic_json(data)
    if isinstance(data, dict):
        if "conversations" in data and isinstance(data["conversations"], list):
            return detect_and_parse(filename, json.dumps(data["conversations"]).encode())
        if "messages" in data:
            return "generic", parse_generic_json(data)
        if "mapping" in data:
            return "chatgpt", parse_chatgpt([data])
        if "chat_messages" in data:
            return "claude", parse_claude([data])
    raise ValueError("Formato non riconosciuto. Supportati: conversations.json di ChatGPT o Claude, "
                     "Takeout di Gemini (Le mie attività, JSON), JSON con messaggi role/content, Markdown o testo.")


def to_markdown(conv: dict) -> str:
    label = PLATFORM_LABEL.get(conv["platform"], "Assistente")
    out = [f"> Conversazione importata da {label}"
           + (f", id `{conv['conversation_id']}`" if conv.get("conversation_id") else "")
           + (f", iniziata il {conv['created']}" if conv.get("created") else ", data originale non disponibile")
           + ". Il testo è riportato fedelmente.\n"]
    for m in conv["messages"]:
        who = m.get("author_label") or (label if m["role"] == "assistant" and conv["platform"] not in ("generic", "markdown")
                                        else ROLE_LABEL.get(m["role"], "Sconosciuto"))
        when = f" · {m['timestamp'].replace('T', ' ')[:16]}" if m.get("timestamp") else ""
        out.append(f"## {who}{when}\n\n{m['text']}\n")
    return "\n".join(out)


class ConversationImporter:
    """Preview → selection → commit, like the document importer of Phase 2."""

    def __init__(self, knowledge, index, staging_dir):
        self.knowledge = knowledge
        self.index = index
        self.staging = staging_dir
        self.staging.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def fingerprint(conv: dict) -> str:
        from ..storage import sha
        if conv.get("conversation_id"):
            key = f"{conv['platform']}:{conv['conversation_id']}"
        else:
            key = conv["platform"] + ":" + "\n".join(m["text"] for m in conv["messages"])
        return sha(key.encode("utf-8"))

    def preview(self, filename: str, raw: bytes) -> dict:
        import secrets
        fmt, convs = detect_and_parse(filename, raw)
        convs = [c for c in convs if c["messages"]]
        token = f"conv_{secrets.token_hex(6)}"
        items = []
        for i, c in enumerate(convs):
            fp = self.fingerprint(c)
            dup = self.index.find_by_source_hash(fp)
            c["fingerprint"] = fp
            items.append({
                "index": i, "title": c["title"], "platform": c["platform"], "conversation_id": c["conversation_id"],
                "created": c["created"], "updated": c["updated"], "messages": len(c["messages"]),
                "user_messages": sum(1 for m in c["messages"] if m["role"] == "user"),
                "characters": sum(len(m["text"]) for m in c["messages"]),
                "first_message": next((m["text"][:240] for m in c["messages"] if m["role"] == "user"), c["messages"][0]["text"][:240]),
                "warnings": c["warnings"],
                "duplicate_of": {"id": dup["id"], "title": dup["title"]} if dup else None,
            })
        (self.staging / f"{token}.json").write_text(json.dumps(convs, ensure_ascii=False), encoding="utf-8")
        return {"token": token, "format": fmt, "platform_label": PLATFORM_LABEL.get(fmt, fmt), "filename": filename,
                "conversations": items, "total": len(items)}

    def detail(self, token: str, index: int) -> dict:
        convs = self._load(token)
        if not 0 <= index < len(convs):
            raise KeyError(index)
        return convs[index]

    def _load(self, token: str) -> list[dict]:
        if not re.fullmatch(r"conv_[0-9a-f]{12}", token):
            raise KeyError(token)
        f = self.staging / f"{token}.json"
        if not f.exists():
            raise KeyError(token)
        return json.loads(f.read_text(encoding="utf-8"))

    def commit(self, token: str, indexes: list[int], allow_duplicates: bool = False, tags: Optional[list[str]] = None) -> dict:
        from ..schema import Confidence, DocumentIn, KType
        convs = self._load(token)
        created, skipped = [], []
        for i in indexes:
            if not 0 <= i < len(convs):
                continue
            c = convs[i]
            dup = self.index.find_by_source_hash(c["fingerprint"])
            if dup and not allow_duplicates:
                skipped.append({"title": c["title"], "duplicate_of": dup["id"]})
                continue
            extra = {"conversation": {k: v for k, v in {
                "platform": c["platform"], "conversation_id": c["conversation_id"], "created": c["created"],
                "updated": c["updated"], "message_count": len(c["messages"])}.items() if v is not None},
                "source_hash": c["fingerprint"]}
            doc = self.knowledge.create(DocumentIn(
                title=c["title"][:200], type=KType.reference, section="14_AI_CONTEXT",
                subfolder=f"conversazioni/{c['platform']}", category="conversazioni",
                source=f"{c['platform']}:conversation" + (f":{c['conversation_id']}" if c["conversation_id"] else ""),
                confidence=Confidence.extracted, event_date=(c["created"] or "")[:10] or None,
                tags=["conversazione", c["platform"], *(tags or [])], body=to_markdown(c), extra=extra,
            ), action="import", reason=f"Conversazione importata da {PLATFORM_LABEL.get(c['platform'], c['platform'])}")
            created.append({"id": doc["id"], "title": doc["title"]})
        return {"created": created, "skipped": skipped}

    def discard(self, token: str) -> None:
        try:
            self._load(token)
            (self.staging / f"{token}.json").unlink(missing_ok=True)
        except KeyError:
            pass
