"""Library maintenance: findings the owner can review one by one or in batches.

All checks here are local and deterministic (no model is called, nothing leaves
the computer, nothing runs on a schedule). They only *report*: every fix is an
explicit action in the interface (open, archive, link, extract memories, …).
"""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from .embeddings import cosine
from .service import AI

TEMPLATE_MARKERS = ("## Contenuto\n\n\n## Fonti", "{{title}}")


class Maintenance:
    def __init__(self, ai: AI, memory, relations):
        self.ai = ai
        self.memory = memory
        self.relations = relations

    def _docs(self) -> list[dict]:
        return self.ai.index._rows(
            "SELECT id, title, type, section, category, status, confidence, created, updated, target_date, "
            "inbox_status, tags, word_count, body, frontmatter, path FROM documents "
            "WHERE archived=0 AND section NOT IN ('00_SYSTEM') AND COALESCE(type,'')!='system'")

    def findings(self) -> dict[str, Any]:
        docs = self._docs()
        today = date.today().isoformat()
        stale = (date.today() - timedelta(days=90)).isoformat()
        g = self.ai.index.graph()
        linked = {e["source"] for e in g["edges"]} | {e["target"] for e in g["edges"]}
        out: dict[str, list[dict]] = {k: [] for k in (
            "inbox", "uncategorized", "untagged", "incomplete", "orphans", "duplicates", "outdated_projects",
            "contradictions", "memory_candidates", "relation_candidates", "organize_candidates", "unprocessed_for_memory")}

        def item(d: dict, why: str) -> dict:
            return {"id": d["id"], "title": d["title"], "type": d.get("type"), "section": d.get("section"), "why": why}

        for d in docs:
            fm = d.get("frontmatter") or {}
            body = (d.get("body") or "").strip()
            if d.get("inbox_status") in ("unprocessed", "in_review"):
                out["inbox"].append(item(d, "Elemento dell'Inbox non ancora elaborato"))
                continue
            if fm.get("memory") or d["section"] == "14_AI_CONTEXT":
                continue
            if not d.get("category"):
                out["uncategorized"].append(item(d, "Nessuna categoria"))
            if not d.get("tags"):
                out["untagged"].append(item(d, "Nessun tag"))
            if (d.get("word_count") or 0) < 12 or any(m in body for m in TEMPLATE_MARKERS):
                out["incomplete"].append(item(d, "Testo assente o ancora il modello iniziale"))
            if d["id"] not in linked:
                out["orphans"].append(item(d, "Nessun collegamento con altri documenti"))
            if d.get("type") == "project":
                st = (d.get("status") or "").lower()
                if st == "active" and (d.get("updated") or "") < stale:
                    out["outdated_projects"].append(item(d, f"Progetto attivo non aggiornato dal {d.get('updated')}"))
                elif st not in ("completed", "archived", "abandoned") and d.get("target_date") and d["target_date"] < today:
                    out["outdated_projects"].append(item(d, f"Scadenza superata ({d['target_date']}) ma non completato"))
            if d.get("confidence") == "unverified" and (d.get("updated") or "") < stale:
                out["incomplete"].append(item(d, "Da verificare da oltre 90 giorni"))

        # duplicates: identical titles, or near-identical content (local vectors)
        by_title: dict[str, list[dict]] = {}
        for d in docs:
            if not (d.get("frontmatter") or {}).get("memory"):
                by_title.setdefault(d["title"].strip().lower(), []).append(d)
        seen_pairs = set()
        for group in by_title.values():
            if len(group) > 1:
                for other in group[1:]:
                    seen_pairs.add(frozenset((group[0]["id"], other["id"])))
                    out["duplicates"].append({"a": item(group[0], ""), "b": item(other, ""), "why": "Stesso titolo"})
        vecs = self.ai.retriever.doc_vectors(self.ai.embedder())
        ids = [d["id"] for d in docs if d["id"] in vecs and (d.get("word_count") or 0) >= 12]
        by_id = {d["id"]: d for d in docs}
        for i, a in enumerate(ids):
            for b in ids[i + 1:]:
                if frozenset((a, b)) in seen_pairs:
                    continue
                s = cosine(vecs[a], vecs[b])
                if s >= 0.93:
                    out["duplicates"].append({"a": item(by_id[a], ""), "b": item(by_id[b], ""),
                                              "why": f"Contenuto quasi identico ({s:.2f})"})

        for m in self.memory.memories():
            if m["conflicts_with"]:
                out["contradictions"].append({"id": m["id"], "title": m["title"], "type": m["memory_type"],
                                              "why": "Memoria in contrasto con: " + ", ".join(m["conflicts_with"])})
        for c in self.ai.store.candidates("memory"):
            out["memory_candidates"].append({"id": c["id"], "title": c["data"]["content"][:120],
                                             "why": "Memoria proposta in attesa di revisione"
                                             + (" — possibile contraddizione" if c["data"].get("conflict") else "")})
            if c["data"].get("conflict"):
                out["contradictions"].append({"id": c["id"], "title": c["data"]["content"][:120], "type": "candidate",
                                              "why": "Proposta che aggiorna o contraddice una memoria esistente"})
        for c in self.ai.store.candidates("relation"):
            out["relation_candidates"].append({"id": c["id"], "title": f"{c['data']['source_title']} ↔ {c['data']['target_title']}",
                                               "why": c["data"].get("explanation") or "Collegamento suggerito"})
        for c in self.ai.store.candidates("organize"):
            out["organize_candidates"].append({"id": c["id"], "title": c["data"]["title"], "why": "Catalogazione proposta"})
        out["unprocessed_for_memory"] = [
            {**d, "why": "Mai analizzato per proporre memorie (o modificato dopo l'ultima analisi)"}
            for d in self.memory.unprocessed_documents(30)]
        counts = {k: len(v) for k, v in out.items()}
        return {"findings": out, "counts": counts, "checked": len(docs),
                "note": "Controlli locali: nessun dato è stato inviato a servizi esterni."}
