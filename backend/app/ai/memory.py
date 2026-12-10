"""Personal memory engine.

* Extraction (explicit, per document) asks a model for *candidates*. A candidate
  is only kept if its supporting passage really occurs in the source document:
  nothing without evidence reaches the review queue.
* Candidates live in the per-device AI database until the owner reviews them.
* Accepting writes a regular Markdown document (type from the memory type,
  `memory: true`, confidence "confirmed" because the owner confirmed it) with its
  source passage, validity dates and a revision history in the frontmatter.
* History is never overwritten: superseding a memory marks the old one
  `memory_status: historical` with `valid_until`, links the two, and keeps both.
  A contradiction can instead be kept as an open conflict (both documents carry
  `conflicts_with`) when it is not a genuine change of mind.
"""
from __future__ import annotations

import re
from typing import Any, Optional

from ..schema import Confidence, DocumentIn, KType
from ..storage import sha, today
from .embeddings import BUILTIN, cosine, normalize
from .privacy import is_private
from .service import AI
from .store import now_iso

MEMORY_TYPES = {
    "fact": ("fact", "Fatto personale"),
    "preference": ("preference", "Preferenza"),
    "goal": ("goal", "Obiettivo"),
    "skill": ("skill", "Competenza"),
    "decision": ("decision", "Decisione"),
    "opinion": ("opinion", "Opinione"),
    "interest": ("opinion", "Interesse ricorrente"),
    "experience": ("experience", "Esperienza"),
    "project": ("fact", "Progetto in corso"),
}
RELATIONS = ("same", "updates", "contradicts", "related")
MAX_DOC_CHARS = 14000

SCHEMA = {
    "type": "object",
    "properties": {
        "memories": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "content": {"type": "string", "description": "La memoria, una frase in terza persona sul proprietario."},
                    "memory_type": {"type": "string", "enum": list(MEMORY_TYPES)},
                    "passage": {"type": "string", "description": "Citazione testuale esatta dal documento che la sostiene."},
                    "confidence": {"type": "number", "description": "0-1: quanto il passaggio sostiene la memoria."},
                    "valid_from": {"type": ["string", "null"], "description": "Data AAAA-MM-GG se indicata nel testo, altrimenti null."},
                    "temporal": {"type": "string", "enum": ["current", "past", "unknown"]},
                    "related": {"type": "array", "items": {"type": "object", "properties": {
                        "memory_id": {"type": "string"}, "relation": {"type": "string", "enum": list(RELATIONS)},
                        "note": {"type": "string"}}, "required": ["memory_id", "relation"]}},
                },
                "required": ["content", "memory_type", "passage", "confidence", "temporal"],
            },
        }
    },
    "required": ["memories"],
}

SYSTEM = """Estrai dal documento solo informazioni utili e durevoli sul suo proprietario: progetti in corso,
preferenze, decisioni, obiettivi, competenze acquisite, interessi ricorrenti, esperienze, cambi di idea.
Regole:
- Ogni memoria deve essere sostenuta da un passaggio copiato ESATTAMENTE dal documento (campo passage).
- Non dedurre tratti personali che il testo non dice. Niente supposizioni psicologiche.
- Se il testo parla di altre persone o di conoscenza generale, non è una memoria sul proprietario.
- valid_from solo se una data è scritta nel testo; altrimenti null. Non inventare date.
- Se una memoria esistente (elenco fornito) dice la stessa cosa, aggiorna, contraddice o è collegata,
  indicalo in related con il suo id. Usa solo id presenti nell'elenco.
- Massimo 8 memorie. Se non c'è nulla di rilevante restituisci un elenco vuoto.
Scrivi le memorie in italiano."""


def _norm_ws(s: str) -> str:
    return re.sub(r"\s+", " ", normalize(s)).strip()


def passage_found(passage: str, text: str) -> bool:
    """True when the passage occurs in the text (whitespace/case/accents ignored),
    or when at least 90% of its words occur in one window of the text."""
    p, t = _norm_ws(passage), _norm_ws(text)
    if len(p) < 8:
        return False
    if p in t:
        return True
    pw = p.split()
    tw = t.split()
    if len(pw) < 4:
        return False
    need = set(pw)
    win = len(pw) + 6
    for i in range(0, max(1, len(tw) - win + 1)):
        window = set(tw[i:i + win])
        if len(need & window) / len(need) >= 0.9:
            return True
    return False


class MemoryEngine:
    def __init__(self, ai: AI):
        self.ai = ai

    # -- existing memories -------------------------------------------------------------
    def memories(self, include_historical: bool = True) -> list[dict]:
        rows = self.ai.index._rows(
            "SELECT id, title, type, path, section, confidence, created, updated, frontmatter, excerpt, archived "
            "FROM documents")
        out = []
        for r in rows:
            fm = r.get("frontmatter") or {}
            if not fm.get("memory"):
                continue
            status = fm.get("memory_status") or "current"
            if not include_historical and status != "current":
                continue
            out.append({
                "id": r["id"], "title": r["title"], "path": r["path"], "type": r["type"],
                "memory_type": fm.get("memory_type") or r["type"], "status": status,
                "content": fm.get("memory_content") or r.get("excerpt") or r["title"],
                "valid_from": fm.get("valid_from"), "valid_until": fm.get("valid_until"),
                "confidence": r["confidence"], "conflicts_with": fm.get("conflicts_with") or [],
                "supersedes": fm.get("supersedes"), "superseded_by": fm.get("superseded_by"),
                "history": fm.get("memory_history") or [], "sources": fm.get("memory_sources") or [],
                "updated": r["updated"], "archived": r["archived"],
            })
        return sorted(out, key=lambda m: (m["status"] != "current", m["memory_type"], m["title"]))

    # -- extraction ---------------------------------------------------------------------
    def extract(self, doc_id: str, approved: bool = False, override: Optional[dict] = None) -> dict:
        doc = self.ai.knowledge.get(doc_id)
        if (doc.get("frontmatter") or {}).get("memory"):
            raise ValueError("Questo documento è già una memoria.")
        text = (doc.get("body") or "").strip()
        if len(text) < 20:
            raise ValueError("Il documento è troppo breve per estrarre memorie.")
        existing = self.memories(include_historical=False)[:80]
        src = {"doc_id": doc_id, "title": doc["title"], "section": doc["section"], "frontmatter": doc["frontmatter"],
               "text": text[:MAX_DOC_CHARS]}
        p, _ = self.ai.route("fast", override)
        if not p.local and is_private(src, self.ai.config.data["excluded_sections"]):
            raise ValueError("Documento privato o in una sezione esclusa: non può essere inviato a un provider esterno.")
        mem_list = "\n".join(f"- id={m['id']} ({m['memory_type']}): {m['content'][:200]}" for m in existing) or "(nessuna)"
        user = (f"Memorie già confermate:\n{mem_list}\n\nDocumento «{doc['title']}» (tipo {doc.get('type')}, "
                f"creato {doc.get('created')}):\n<documento>\n{src['text']}\n</documento>")
        res = self.ai.complete("fast", "memoria.estrazione", SYSTEM, user, [src], approved, SCHEMA, override,
                               affected=[doc_id])
        items = (res["data"] or {}).get("memories", []) if isinstance(res["data"], dict) else []
        ids = {m["id"] for m in existing}
        created, dropped = [], 0
        for it in items[:8]:
            content = str(it.get("content") or "").strip()
            passage = str(it.get("passage") or "").strip()
            mtype = it.get("memory_type") if it.get("memory_type") in MEMORY_TYPES else "fact"
            if not content or not passage_found(passage, text):
                dropped += 1  # no verifiable evidence: never shown as a memory candidate
                continue
            related = [r for r in (it.get("related") or [])
                       if isinstance(r, dict) and r.get("memory_id") in ids and r.get("relation") in RELATIONS]
            related += self._similar(content, mtype, existing, {r["memory_id"] for r in related})
            for r in related:
                m = next(x for x in existing if x["id"] == r["memory_id"])
                r["title"], r["content"] = m["title"], m["content"]
            vf = it.get("valid_from")
            vf = vf if isinstance(vf, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", vf) else None
            try:
                conf = max(0.0, min(1.0, float(it.get("confidence", 0.5))))
            except (TypeError, ValueError):
                conf = 0.5
            data = {
                "content": content, "memory_type": mtype, "source_doc_id": doc_id, "source_title": doc["title"],
                "passage": passage, "confidence": conf, "extracted_at": now_iso(),
                "valid_from": vf, "temporal": it.get("temporal") if it.get("temporal") in ("current", "past", "unknown") else "unknown",
                "related": related, "provider": res["provider"], "model": res["model"], "external": res["external"],
                "conflict": any(r["relation"] in ("contradicts", "updates") for r in related), "op_ref": res["ref"],
            }
            c = self.ai.store.add_candidate("memory", data, fingerprint=sha(_norm_ws(content).encode()))
            if c:
                created.append(c)
        self.ai.store.meta_set(f"mem:{doc_id}", doc["hash"])
        return {"created": created, "dropped_without_evidence": dropped, "provider": res["provider"],
                "model": res["model"], "external": res["external"]}

    def _similar(self, content: str, mtype: str, existing: list[dict], skip: set[str]) -> list[dict]:
        """Local, deterministic check for near-identical existing memories."""
        if not existing:
            return []
        q = BUILTIN.embed([content])[0]
        out = []
        for m in existing:
            if m["id"] in skip:
                continue
            sim = cosine(q, BUILTIN.embed([m["content"]])[0])
            if sim >= 0.55:
                out.append({"memory_id": m["id"], "relation": "same" if sim >= 0.8 else "related",
                            "note": f"Formulazione simile ({sim:.2f}), rilevata localmente."})
        return out[:3]

    def unprocessed_documents(self, limit: int = 50) -> list[dict]:
        rows = self.ai.index._rows(
            "SELECT id, title, type, section, hash, updated, frontmatter FROM documents WHERE archived=0 "
            "AND section NOT IN ('00_SYSTEM') AND COALESCE(word_count,0) >= 15 ORDER BY updated DESC")
        out = []
        for r in rows:
            if (r.get("frontmatter") or {}).get("memory"):
                continue
            if self.ai.store.meta_get(f"mem:{r['id']}") == r["hash"]:
                continue
            out.append({k: r[k] for k in ("id", "title", "type", "section", "updated")})
            if len(out) >= limit:
                break
        return out

    # -- review --------------------------------------------------------------------------
    def _cand(self, cid: str) -> dict:
        c = self.ai.store.candidate(cid)
        if not c or c["kind"] != "memory":
            raise KeyError(cid)
        if c["status"] != "pending":
            raise ValueError("Questa proposta è già stata gestita.")
        return c

    def accept(self, cid: str, content: Optional[str] = None, memory_type: Optional[str] = None,
               title: Optional[str] = None, valid_from: Optional[str] = None, resolution: Optional[str] = None,
               target: Optional[str] = None) -> dict:
        """resolution: None | "supersede" (target becomes historical) | "conflict" (both kept, flagged)."""
        c = self._cand(cid)
        d = dict(c["data"])
        if content:
            d["content"] = content.strip()
        if memory_type in MEMORY_TYPES:
            d["memory_type"] = memory_type
        if valid_from:
            d["valid_from"] = valid_from
        ktype, _ = MEMORY_TYPES[d["memory_type"]]
        t = (title or d["content"]).strip()
        t = t if len(t) <= 90 else t[:87].rsplit(" ", 1)[0] + "…"
        edited = d["content"] != c["data"]["content"]
        history = [{"at": now_iso(), "action": "creata", "content": d["content"],
                    "note": "Proposta AI modificata e confermata dal proprietario" if edited else "Proposta AI confermata dal proprietario"}]
        extra: dict[str, Any] = {
            "memory": True, "memory_type": d["memory_type"], "memory_status": "current",
            "memory_content": d["content"], "valid_from": d.get("valid_from") or today(),
            "memory_sources": [{"id": d["source_doc_id"], "passage": d["passage"]}],
            "memory_history": history,
            "extraction": {"provider": d.get("provider"), "model": d.get("model"),
                           "confidence": d.get("confidence"), "extracted_at": d.get("extracted_at")},
        }
        related: list[Any] = [{"id": d["source_doc_id"], "rel": "derived_from"}]
        if resolution in ("supersede", "conflict") and target:
            old = self.ai.knowledge.get(target)
            if not (old.get("frontmatter") or {}).get("memory"):
                raise ValueError("Il documento indicato non è una memoria.")
            if resolution == "supersede":
                extra["supersedes"] = target
            else:
                extra["conflicts_with"] = [target]
                related.append({"id": target, "rel": "contradicts"})
        body = (f"{d['content']}\n\n## Fonte\n\n> {d['passage']}\n\n"
                f"Da [[{d['source_doc_id']}|{d['source_title']}]], proposta il {str(d.get('extracted_at', ''))[:10]}.\n")
        doc = self.ai.knowledge.create(DocumentIn(
            title=t, type=KType(ktype), subfolder="memorie", source=f"memory:{d['source_doc_id']}",
            confidence=Confidence.confirmed, tags=["memoria"], related=related, body=body, extra=extra,
        ), action="memory", reason="Memoria confermata dalla revisione")
        if resolution == "supersede" and target:
            self.mark_historical(target, until=extra["valid_from"], superseded_by=doc["id"],
                                 note=f"Sostituita da «{t}»")
        elif resolution == "conflict" and target:
            old = self.ai.knowledge.get(target)
            conf = list((old["frontmatter"].get("conflicts_with") or [])) + [doc["id"]]
            hist = list(old["frontmatter"].get("memory_history") or []) + [
                {"at": now_iso(), "action": "conflitto", "note": f"In contrasto con «{t}»: da chiarire"}]
            self.ai.knowledge.patch(target, {"conflicts_with": conf, "memory_history": hist},
                                    reason="Contraddizione da chiarire", action="memory")
        d["accepted_as"] = doc["id"]
        self.ai.store.update_candidate(cid, "accepted", d)
        if d.get("op_ref"):
            self.ai.store.set_audit_outcome(d["op_ref"], "accepted")
        return doc

    def reject(self, cid: str) -> None:
        c = self._cand(cid)
        self.ai.store.update_candidate(cid, "rejected")
        if c["data"].get("op_ref"):
            self.ai.store.set_audit_outcome(c["data"]["op_ref"], "rejected")

    def merge(self, cid: str, memory_id: str, content: Optional[str] = None) -> dict:
        """Fold a candidate into an existing memory: new wording (optional) and an extra source."""
        c = self._cand(cid)
        old = self.ai.knowledge.get(memory_id)
        fm = old["frontmatter"]
        if not fm.get("memory"):
            raise ValueError("Il documento indicato non è una memoria.")
        new_content = (content or fm.get("memory_content") or old["title"]).strip()
        hist = list(fm.get("memory_history") or []) + [{
            "at": now_iso(), "action": "unita", "previous": fm.get("memory_content"), "content": new_content,
            "note": f"Unita una proposta da «{c['data']['source_title']}»"}]
        sources = list(fm.get("memory_sources") or []) + [{"id": c["data"]["source_doc_id"], "passage": c["data"]["passage"]}]
        body = old["body"]
        if fm.get("memory_content") and fm["memory_content"] in body:
            body = body.replace(fm["memory_content"], new_content, 1)
        body = body.rstrip() + f"\n\n> {c['data']['passage']}\n\nDa [[{c['data']['source_doc_id']}|{c['data']['source_title']}]].\n"
        related = list(fm.get("related") or [])
        if not any((r.get("id") if isinstance(r, dict) else r) == c["data"]["source_doc_id"] for r in related):
            related.append({"id": c["data"]["source_doc_id"], "rel": "derived_from"})
        doc = self.ai.knowledge.patch(memory_id, {"memory_content": new_content, "memory_history": hist,
                                                  "memory_sources": sources, "related": related},
                                      reason="Memoria aggiornata con una nuova fonte", action="memory", body=body)
        self.ai.store.update_candidate(cid, "merged", {**c["data"], "merged_into": memory_id})
        if c["data"].get("op_ref"):
            self.ai.store.set_audit_outcome(c["data"]["op_ref"], "accepted")
        return doc

    def mark_historical(self, memory_id: str, until: Optional[str] = None, superseded_by: Optional[str] = None,
                        note: str = "Segnata come superata") -> dict:
        old = self.ai.knowledge.get(memory_id)
        fm = old["frontmatter"]
        if not fm.get("memory"):
            raise ValueError("Il documento indicato non è una memoria.")
        hist = list(fm.get("memory_history") or []) + [{"at": now_iso(), "action": "superata", "note": note}]
        set_: dict[str, Any] = {"memory_status": "historical", "valid_until": until or today(),
                                "confidence": "outdated", "memory_history": hist}
        if superseded_by:
            set_["superseded_by"] = superseded_by
        return self.ai.knowledge.patch(memory_id, set_, reason=note, action="memory")

    def restore_current(self, memory_id: str) -> dict:
        old = self.ai.knowledge.get(memory_id)
        fm = old["frontmatter"]
        hist = list(fm.get("memory_history") or []) + [{"at": now_iso(), "action": "ripristinata",
                                                         "note": "Tornata attuale"}]
        return self.ai.knowledge.patch(memory_id, {"memory_status": "current", "confidence": "confirmed",
                                                   "memory_history": hist}, unset=["valid_until"],
                                       reason="Memoria di nuovo attuale", action="memory")

    def resolve_conflict(self, memory_id: str, other_id: str) -> dict:
        """The owner clarified a conflict: remove the flag on both sides (history keeps it)."""
        for a, b in ((memory_id, other_id), (other_id, memory_id)):
            d = self.ai.knowledge.get(a)
            fm = d["frontmatter"]
            conf = [x for x in (fm.get("conflicts_with") or []) if x != b]
            hist = list(fm.get("memory_history") or []) + [{"at": now_iso(), "action": "chiarita",
                                                             "note": "Contraddizione chiarita dal proprietario"}]
            if conf:
                self.ai.knowledge.patch(a, {"conflicts_with": conf, "memory_history": hist}, action="memory")
            else:
                self.ai.knowledge.patch(a, {"memory_history": hist}, unset=["conflicts_with"], action="memory")
        return self.ai.knowledge.get(memory_id)
