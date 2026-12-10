"""Context Bridge: portable context packs for other AI assistants.

Selection is entirely local (no model is called): the pack is built from the
owner's confirmed profile and memories, the relevant projects, preferences,
decisions and the passages that best match the stated goal, within a token
budget. Every item keeps its confidence level and its source document, so the
receiving assistant can tell confirmed facts from interpretations.

Presets only change formatting and the short instructions at the top; they do
not assume access to any provider-specific memory feature.
"""
from __future__ import annotations

import io
import json
import zipfile
from typing import Any, Optional

from .privacy import is_private
from .service import AI

SECTIONS = {
    "profile": "Profilo personale",
    "projects": "Progetti rilevanti",
    "preferences": "Preferenze",
    "technical": "Contesto tecnico e competenze",
    "decisions": "Decisioni precedenti",
    "knowledge": "Conoscenze di supporto",
}
FILE_NAMES = {"profile": "profilo.md", "projects": "progetti.md", "preferences": "preferenze.md",
              "technical": "contesto-tecnico.md", "decisions": "decisioni.md", "knowledge": "conoscenze.md"}
CONF_LABEL = {"confirmed": "confermato", "extracted": "estratto da una fonte", "inferred": "interpretazione AI",
              "unverified": "da verificare", "outdated": "superato"}
PRESETS = {
    "claude": "Claude",
    "chatgpt": "ChatGPT",
    "gemini": "Gemini",
    "generic": "Altro assistente / agente / modello locale",
}

INTRO = {
    "claude": ("Di seguito trovi il contesto personale che ho preparato con SECOND SELF, la mia biblioteca personale. "
               "È racchiuso in tag XML. Usalo per rispondere tenendo conto di chi sono e del lavoro in corso. "
               "Ogni elemento indica il livello di certezza: tratta come fatti solo quelli \"confermato\"; "
               "il resto va considerato con cautela. Se qualcosa non è nel contesto, chiedimelo invece di supporlo."),
    "chatgpt": ("Contesto personale preparato con SECOND SELF (la mia biblioteca personale). Usalo per questa "
                "conversazione. Ogni voce riporta la certezza: \"confermato\" sono fatti verificati da me; "
                "\"estratto\", \"da verificare\" e \"interpretazione AI\" vanno usati con cautela. Se un'informazione "
                "manca, chiedimela invece di inventarla."),
    "gemini": ("Ecco il mio contesto personale (da SECOND SELF). Leggilo prima di rispondere. Le etichette di "
               "certezza indicano cosa è un fatto confermato e cosa no. Non dedurre dettagli personali che non sono qui."),
    "generic": ("Contesto personale esportato da SECOND SELF. Le voci riportano tipo, certezza e documento di origine. "
                "Considera come fatti solo le voci confermate."),
}


def estimate_tokens(text: str) -> int:
    """Rough, provider-independent estimate (~4 characters per token)."""
    return max(1, round(len(text) / 4))


class ContextBridge:
    def __init__(self, ai: AI):
        self.ai = ai

    def _row_item(self, d: dict, section: str, priority: float, reason: str, text: Optional[str] = None) -> dict:
        body = (text if text is not None else (d.get("excerpt") or "")).strip()
        return {"section": section, "doc_id": d["id"], "title": d["title"], "type": d.get("type"),
                "confidence": d.get("confidence"), "date": d.get("event_date") or d.get("created"),
                "text": body, "priority": priority, "reason": reason,
                "_private": is_private(d, self.ai.config.data["excluded_sections"])}

    def _docs(self, where: str, params: tuple = ()) -> list[dict]:
        return self.ai.index._rows(
            "SELECT id, title, type, section, status, confidence, created, updated, event_date, excerpt, body, "
            f"frontmatter, tags FROM documents WHERE archived=0 AND {where}", params)

    def candidates(self, goal: str, project_id: Optional[str], sections: list[str]) -> list[dict]:
        items: list[dict] = []
        goal = goal.strip()
        if "profile" in sections:
            for d in self._docs("section='01_IDENTITY' AND COALESCE(type,'')!='system' AND COALESCE(body,'')!=''"):
                fm = d.get("frontmatter") or {}
                if fm.get("memory_status") == "historical":
                    continue
                text = fm.get("memory_content") or (d.get("body") or "")[:900]
                pr = 0.9 if d.get("confidence") == "confirmed" else 0.5
                items.append(self._row_item(d, "profile", pr, "profilo", text))
            for d in self._docs("type IN ('skill','goal')"):
                fm = d.get("frontmatter") or {}
                if fm.get("memory_status") == "historical":
                    continue
                items.append(self._row_item(d, "technical" if d["type"] == "skill" else "profile", 0.55,
                                            "competenza" if d["type"] == "skill" else "obiettivo",
                                            fm.get("memory_content") or (d.get("body") or "")[:500]))
        if "preferences" in sections:
            for d in self._docs("(type='preference' OR section='09_PREFERENCES') AND COALESCE(type,'')!='system'"):
                fm = d.get("frontmatter") or {}
                if fm.get("memory_status") == "historical":
                    continue
                items.append(self._row_item(d, "preferences", 0.6, "preferenza",
                                            fm.get("memory_content") or (d.get("body") or "")[:600]))
        if "projects" in sections:
            if project_id:
                p = self._docs("id=?", (project_id,))
                if p:
                    items.append(self._row_item(p[0], "projects", 1.0, "progetto scelto", (p[0].get("body") or "")[:3000]))
                for nb in self.ai.retriever.neighbours(project_id):
                    for d in self._docs("id=?", (nb,)):
                        sec = "decisions" if d.get("type") == "decision" else "projects"
                        items.append(self._row_item(d, sec, 0.8, "collegato al progetto", (d.get("body") or "")[:1200]))
            else:
                for d in self._docs("type='project' AND status IN ('active','planning')"):
                    fm = d.get("frontmatter") or {}
                    text = (fm.get("objective") or d.get("excerpt") or "")
                    items.append(self._row_item(d, "projects", 0.5, f"progetto {d.get('status')}", str(text)[:500]))
        if goal:
            hits = self.ai.retriever.search(goal, k=24, embedder=self.ai.embedder()
                                            if self.ai.embedder().local else None)
            for rank, h in enumerate(hits):
                t = h.get("type")
                sec = ("decisions" if t == "decision" else "preferences" if t == "preference"
                       else "technical" if t in ("skill", "knowledge", "reference") and h["section"] == "03_KNOWLEDGE"
                       else "projects" if t == "project" else "knowledge")
                if sec not in sections:
                    sec = "knowledge" if "knowledge" in sections else None
                if not sec:
                    continue
                items.append({"section": sec, "doc_id": h["doc_id"], "title": h["title"], "type": t,
                              "confidence": h.get("confidence"), "date": h.get("event_date") or h.get("created"),
                              "text": (f"{h['heading']}: " if h.get("heading") else "") + h["text"],
                              "priority": 0.95 - rank * 0.02, "reason": "; ".join(h["reasons"]) or "pertinente all'obiettivo",
                              "_private": is_private(h, self.ai.config.data["excluded_sections"])})
        # one entry per (doc, section, text): keep the highest priority
        best: dict[tuple, dict] = {}
        for it in items:
            key = (it["doc_id"], it["text"][:80])
            if key not in best or it["priority"] > best[key]["priority"]:
                best[key] = it
        return sorted(best.values(), key=lambda x: -x["priority"])

    def build(self, goal: str = "", project_id: Optional[str] = None, preset: str = "generic",
              budget: int = 4000, sections: Optional[list[str]] = None, fmt: str = "markdown",
              include_private: bool = False, include_outdated: bool = False,
              include_unverified: bool = True) -> dict:
        sections = [s for s in (sections or list(SECTIONS)) if s in SECTIONS]
        preset = preset if preset in PRESETS else "generic"
        budget = max(300, min(int(budget), 200_000))
        cands = self.candidates(goal, project_id, sections)
        excluded: list[dict] = []
        pool = []
        for c in cands:
            why = None
            if c["_private"] and not include_private:
                why = "privato o in una sezione esclusa"
            elif c.get("confidence") == "outdated" and not include_outdated:
                why = "superato"
            elif c.get("confidence") in ("unverified", "inferred") and not include_unverified:
                why = "non verificato"
            elif not c["text"].strip():
                why = "senza testo"
            if why:
                excluded.append({**_pub(c), "why": why})
            else:
                pool.append(c)
        header_tokens = estimate_tokens(INTRO[preset]) + 60
        used = header_tokens
        chosen: list[dict] = []
        for c in pool:  # already sorted by priority
            cost = estimate_tokens(c["text"]) + 25
            if used + cost > budget:
                # try a shortened version of long items before dropping them
                room = (budget - used - 25) * 4
                if room > 240 and len(c["text"]) > room:
                    c = {**c, "text": c["text"][:room].rsplit(" ", 1)[0] + " […]", "truncated": True}
                    cost = estimate_tokens(c["text"]) + 25
                else:
                    excluded.append({**_pub(c), "why": "oltre il budget di token"})
                    continue
            chosen.append(c)
            used += cost
        content = self.render(chosen, preset, goal, fmt)
        # the estimate above is per item; enforce the budget on the final text as well
        while chosen and estimate_tokens(content) > budget:
            drop = min(chosen, key=lambda x: x["priority"])
            chosen.remove(drop)
            excluded.append({**_pub(drop), "why": "oltre il budget di token"})
            content = self.render(chosen, preset, goal, fmt)
        total_mass = sum(c["priority"] for c in pool) or 1.0
        coverage = round(sum(c["priority"] for c in chosen) / total_mass, 3)
        files = self.render_files(chosen, preset, goal)
        return {
            "preset": preset, "preset_label": PRESETS[preset], "format": fmt, "goal": goal, "project_id": project_id,
            "budget": budget, "estimated_tokens": estimate_tokens(content), "documents": len({c["doc_id"] for c in chosen}),
            "items": [_pub(c) for c in chosen], "excluded": excluded,
            "sections": {s: sum(1 for c in chosen if c["section"] == s) for s in sections},
            "empty_sections": [SECTIONS[s] for s in sections if not any(c["section"] == s for c in chosen)],
            "coverage": coverage, "content": content, "files": {k: v for k, v in files.items()},
            "note": "Stima dei token: circa 4 caratteri per token. Il conteggio reale dipende dal modello.",
        }

    # -- rendering ----------------------------------------------------------------------
    @staticmethod
    def _line(c: dict) -> str:
        meta = [c.get("type") or "documento", CONF_LABEL.get(c.get("confidence") or "", c.get("confidence") or "n.d.")]
        if c.get("date"):
            meta.append(str(c["date"]))
        return f"### {c['title']}\n_{' · '.join(meta)} · fonte: {c['doc_id']}_\n\n{c['text'].strip()}\n"

    def render(self, chosen: list[dict], preset: str, goal: str, fmt: str) -> str:
        if fmt == "json":
            return json.dumps({
                "generated_by": "SECOND SELF — Context Bridge", "instructions": INTRO[preset], "goal": goal or None,
                "confidence_levels": CONF_LABEL,
                "sections": {SECTIONS[s]: [{k: c.get(k) for k in ("title", "type", "confidence", "date", "text", "doc_id")}
                                           for c in chosen if c["section"] == s] for s in SECTIONS
                             if any(c["section"] == s for c in chosen)},
                "sources": sorted({c["doc_id"] for c in chosen}),
            }, ensure_ascii=False, indent=2)
        groups = [(s, [c for c in chosen if c["section"] == s]) for s in SECTIONS]
        groups = [(s, cs) for s, cs in groups if cs]
        if preset == "claude" and fmt == "markdown":
            parts = [INTRO[preset], ""]
            if goal:
                parts.append(f"<obiettivo>{goal}</obiettivo>\n")
            for s, cs in groups:
                parts.append(f"<{s}>\n" + "\n".join(self._line(c) for c in cs) + f"</{s}>\n")
            parts.append("<fonti>" + ", ".join(sorted({c['doc_id'] for c in chosen})) + "</fonti>")
            return "\n".join(parts)
        if fmt == "text":
            parts = [INTRO[preset], ""]
            if goal:
                parts.append(f"OBIETTIVO: {goal}\n")
            for s, cs in groups:
                parts.append(SECTIONS[s].upper())
                for c in cs:
                    parts.append(f"- {c['title']} ({CONF_LABEL.get(c.get('confidence') or '', 'n.d.')}): "
                                 + " ".join(c["text"].split()))
                parts.append("")
            return "\n".join(parts)
        title = {"chatgpt": "# Il mio contesto personale", "gemini": "# Contesto personale",
                 "generic": "# Contesto personale (SECOND SELF)", "claude": "# Contesto personale"}[preset]
        parts = [title, "", INTRO[preset], ""]
        if goal:
            parts += ["## Obiettivo di questa conversazione", "", goal, ""]
        for s, cs in groups:
            parts.append(f"## {SECTIONS[s]}\n")
            parts += [self._line(c) for c in cs]
        parts += ["## Fonti", "", ", ".join(sorted({c['doc_id'] for c in chosen}))]
        return "\n".join(parts)

    def render_files(self, chosen: list[dict], preset: str, goal: str) -> dict[str, str]:
        out = {}
        for s, name in FILE_NAMES.items():
            cs = [c for c in chosen if c["section"] == s]
            if cs:
                out[name] = f"# {SECTIONS[s]}\n\n" + "\n".join(self._line(c) for c in cs)
        out["LEGGIMI.md"] = (f"# Contesto personale — {PRESETS[preset]}\n\n{INTRO[preset]}\n\n"
                             + (f"Obiettivo: {goal}\n\n" if goal else "")
                             + "File: " + ", ".join(n for n in out if n != "LEGGIMI.md") + "\n")
        out["fonti.md"] = "# Fonti\n\n" + "\n".join(
            f"- {c['title']} — `{c['doc_id']}` ({CONF_LABEL.get(c.get('confidence') or '', 'n.d.')})"
            for c in {c["doc_id"]: c for c in chosen}.values())
        return out

    @staticmethod
    def zip_files(files: dict[str, str]) -> bytes:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for name, text in files.items():
                z.writestr(name, text)
        return buf.getvalue()


def _pub(c: dict) -> dict:
    return {k: v for k, v in c.items() if not k.startswith("_")}
