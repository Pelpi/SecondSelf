"""Knowledge operations: summaries, analysis, project assistance, organisation.

Summaries and analyses are temporary: they are returned to the interface with
their (verified) citations and are saved only if the owner asks to, as a new
document marked `confidence: inferred`. Organisation suggestions are proposals
that modify a document only when accepted.
"""
from __future__ import annotations

from typing import Any, Optional

from ..schema import Confidence, DocumentIn, KType
from .rag import format_sources, public_source, verify_citations
from .service import AI

SUMMARY_KINDS = ("document", "project", "category", "topic")
ANALYSES = {
    "themes": "Individua i temi ricorrenti nelle fonti, con quanti e quali documenti li sostengono.",
    "contradictions": "Individua affermazioni che si contraddicono tra le fonti. Per ognuna cita entrambe le fonti "
                      "e indica se sembra un cambio di idea nel tempo (date diverse) o un'incoerenza da chiarire.",
    "missing": "Individua le informazioni mancanti: domande aperte, decisioni non motivate, dati assenti che "
               "servirebbero per proseguire.",
    "outdated": "Individua informazioni che potrebbero essere superate (date passate, stati non aggiornati, "
                "fonti più recenti che dicono altro).",
}

BASE = """Sei Callimaco, il bibliotecario di SELF CASTLE. Lavori solo sulle fonti fornite in <fonti> e le citi con [n].
Non inventare nulla che non sia nelle fonti; se le fonti non bastano, dillo. Segnala come "Interpretazione:" ogni
tua deduzione. Rispondi in italiano, con brevi sezioni e titoli quando utile."""

ORGANIZE_SCHEMA = {
    "type": "object",
    "properties": {
        "type": {"type": "string", "enum": [t.value for t in KType if t.value not in ("system",)]},
        "category": {"type": "string"},
        "tags": {"type": "array", "items": {"type": "string"}},
        "title": {"type": "string"},
        "reason": {"type": "string"},
    },
    "required": ["type", "tags", "reason"],
}

CLASSIFY_SCHEMA = {
    "type": "object",
    "properties": {
        "tower": {"type": "string", "enum": ["cultura", "lavoro", "creativita", "personale"]},
        "type": {"type": "string", "enum": [t.value for t in KType if t.value not in ("system",)]},
        "category": {"type": "string"},
        "tags": {"type": "array", "items": {"type": "string"}},
        "reason": {"type": "string"},
    },
    "required": ["tower", "type", "reason"],
}


STRUCTURE_SCHEMA = {
    "type": "object",
    "properties": {
        "rooms": {"type": "array", "items": {"type": "object", "properties": {
            "name": {"type": "string"}, "floor": {"type": "integer"},
            "kind": {"type": "string", "enum": ["library", "reading", "study", "archive", "office", "meeting", "lab",
                                                "atelier", "gallery", "writing", "reflection", "hall"]},
            "keywords": {"type": "array", "items": {"type": "string"}},
            "description": {"type": "string"}}, "required": ["name", "floor", "kind"]}},
        "categories": {"type": "array", "items": {"type": "string"}},
        "tags": {"type": "array", "items": {"type": "string"}},
        "reason": {"type": "string"},
    },
    "required": ["rooms", "reason"],
}


class Operations:
    def __init__(self, ai: AI):
        self.ai = ai

    # -- source gathering (local) ------------------------------------------------------
    def _doc_sources(self, doc_id: str, max_chunks: int = 12) -> list[dict]:
        self.ai.sync(embed=False)
        meta = self.ai.retriever.doc_meta(doc_id)
        if not meta:
            raise KeyError(doc_id)
        out = []
        for c in self.ai.retriever.chunks_of(doc_id)[:max_chunks]:
            out.append({"chunk_id": c["chunk_id"], "doc_id": doc_id, "title": meta["title"], "type": meta.get("type"),
                        "section": meta.get("section"), "path": meta["path"], "heading": c["heading"],
                        "text": c["text"], "start_line": c["start_line"], "end_line": c["end_line"],
                        "confidence": meta.get("confidence"), "created": meta.get("created"),
                        "event_date": meta.get("event_date"), "source": meta.get("source"),
                        "tags": meta.get("tags") or [], "frontmatter": meta.get("frontmatter") or {},
                        "reasons": ["documento richiesto"]})
        return out

    def gather(self, kind: str, target: str, approved: bool = False, limit: int = 24) -> list[dict]:
        if kind == "document":
            return self._doc_sources(target, limit)
        if kind == "project":
            srcs = self._doc_sources(target, 8)
            for nb in sorted(self.ai.retriever.neighbours(target)):
                srcs += self._doc_sources(nb, 3)
            title = srcs[0]["title"] if srcs else target
            seen = {s["chunk_id"] for s in srcs}
            for s in self.ai.retrieve(title, k=8, approved=approved):
                if s["chunk_id"] not in seen:
                    srcs.append({**s, "reasons": s["reasons"] + ["citato insieme al progetto"]})
            return srcs[:limit]
        if kind == "category":
            rows = self.ai.index._rows("SELECT id FROM documents WHERE lower(category)=lower(?) AND archived=0 "
                                       "ORDER BY updated DESC LIMIT 20", (target,))
            srcs = []
            for r in rows:
                srcs += self._doc_sources(r["id"], 2)
            return srcs[:limit]
        if kind == "topic":
            return self.ai.retrieve(target, k=min(limit, 16), approved=approved)
        raise ValueError(f"Ambito sconosciuto: {kind}")

    def _run(self, task: str, operation: str, instruction: str, sources: list[dict], approved: bool,
             override: Optional[dict], affected: Optional[list[str]] = None, max_tokens: int = 2500) -> dict:
        if not sources:
            return {"text": "Nella biblioteca non ci sono fonti pertinenti per questa operazione.", "sources": [],
                    "grounded": False, "provider": None, "model": None, "external": False}
        p, _ = self.ai.route(task, override)
        sources, withheld = self.ai.scope(sources, not p.local)
        if not sources:
            return {"text": "Tutte le fonti pertinenti sono private o in sezioni escluse: non possono essere "
                            "inviate al provider esterno selezionato.", "sources": [], "grounded": False,
                    "provider": p.label, "model": None, "external": False, "withheld": withheld}
        user = f"{format_sources(sources)}\n\nCompito: {instruction}"
        res = self.ai.complete(task, operation, BASE, user, sources, approved, None, override,
                               max_tokens=max_tokens, affected=affected)
        text, used, invalid = verify_citations(res["text"], len(sources))
        return {"text": text, "sources": [public_source(s, i) for i, s in enumerate(sources, 1)], "cited": used,
                "invalid_citations": invalid, "grounded": True, "provider": res["provider"], "model": res["model"],
                "external": res["external"], "withheld": withheld, "ref": res["ref"]}

    # -- operations ------------------------------------------------------------------
    def summarize(self, kind: str, target: str, chronological: bool = False, approved: bool = False,
                  override: Optional[dict] = None) -> dict:
        sources = self.gather(kind, target, approved)
        if chronological:
            sources.sort(key=lambda s: s.get("event_date") or s.get("created") or "")
            instr = ("Ricostruisci in ordine cronologico come si è evoluto l'argomento: per ogni momento indica la "
                     "data (solo se presente nelle fonti), cosa è cambiato e la fonte. Non inventare date.")
        else:
            instr = {"document": "Riassumi il documento.",
                     "project": "Riassumi tutto ciò che la biblioteca sa di questo progetto: obiettivo, stato, decisioni, "
                                "problemi aperti, documenti collegati.",
                     "category": "Riassumi i contenuti di questa categoria e i temi principali.",
                     "topic": f"Riassumi tutto ciò che la biblioteca contiene su: {target}"}[kind]
        return self._run("advanced", f"sintesi.{kind}", instr, sources, approved, override,
                         [target] if kind in ("document", "project") else None)

    def analyze(self, analysis: str, kind: str, target: str, approved: bool = False,
                override: Optional[dict] = None) -> dict:
        if analysis not in ANALYSES:
            raise ValueError(f"Analisi sconosciuta: {analysis}")
        sources = self.gather(kind, target, approved)
        return self._run("advanced", f"analisi.{analysis}", ANALYSES[analysis], sources, approved, override)

    def compare(self, a: str, b: str, approved: bool = False, override: Optional[dict] = None) -> dict:
        sources = self._doc_sources(a, 8) + self._doc_sources(b, 8)
        ta = sources[0]["title"] if sources else a
        instr = (f"Confronta i due documenti («{ta}» e l'altro): obiettivi, approcci, scelte, somiglianze, differenze, "
                 "e come una versione si è evoluta rispetto all'altra se le date lo indicano.")
        return self._run("advanced", "analisi.confronto", instr, sources, approved, override, [a, b])

    def project_brief(self, project_id: str, approved: bool = False, override: Optional[dict] = None) -> dict:
        sources = self.gather("project", project_id, approved, 28)
        sources.sort(key=lambda s: s.get("event_date") or s.get("created") or "")
        instr = ("Prepara un brief del progetto per riprendere il lavoro, con queste sezioni: Obiettivo; Stato attuale; "
                 "Storia (cronologica, con date solo se presenti); Decisioni prese (con motivazioni); Questioni aperte; "
                 "Cosa considerare prima di continuare; Documenti utili. Cita ogni punto.")
        return self._run("advanced", "progetto.brief", instr, sources, approved, override, [project_id], 3500)

    # -- organisation proposals ------------------------------------------------------------
    def organize(self, doc_id: str, approved: bool = False, override: Optional[dict] = None) -> dict:
        sources = self._doc_sources(doc_id, 6)
        if not sources:
            raise ValueError("Documento vuoto.")
        p, _ = self.ai.route("fast", override)
        sources, _w = self.ai.scope(sources, not p.local)
        if not sources:
            raise ValueError("Documento privato o in una sezione esclusa.")
        doc = self.ai.knowledge.get(doc_id)
        tags = [r["tag"] for r in self.ai.index._rows("SELECT tag, count(*) n FROM tags GROUP BY tag ORDER BY n DESC LIMIT 60")]
        cats = [r["category"] for r in self.ai.index._rows(
            "SELECT category, count(*) n FROM documents WHERE category IS NOT NULL GROUP BY category ORDER BY n DESC LIMIT 30")]
        user = (f"{format_sources(sources)}\n\nDocumento «{doc['title']}», tipo attuale: {doc.get('type')}, "
                f"categoria: {doc.get('category')}, tag: {', '.join(doc.get('tags') or []) or 'nessuno'}.\n"
                f"Tag già usati nella biblioteca: {', '.join(tags)}\nCategorie esistenti: {', '.join(cats)}\n"
                "Proponi tipo, categoria, tag (preferisci quelli esistenti, massimo 6) ed eventualmente un titolo migliore. "
                "Motiva in una frase.")
        res = self.ai.complete("fast", "organizza.documento", "Sei un catalogatore preciso. Rispondi in italiano.",
                               user, sources, approved, ORGANIZE_SCHEMA, override, max_tokens=600, affected=[doc_id])
        r: dict[str, Any] = res["data"] if isinstance(res["data"], dict) else {}
        proposal = {k: r.get(k) for k in ("type", "category", "tags", "title") if r.get(k)}
        if isinstance(proposal.get("tags"), list):
            proposal["tags"] = [str(t).strip().lstrip("#").lower() for t in proposal["tags"]][:6]
        current = {"type": doc.get("type"), "category": doc.get("category"), "tags": doc.get("tags") or [],
                   "title": doc["title"]}
        changes = {k: v for k, v in proposal.items() if v and v != current.get(k)}
        data = {"doc_id": doc_id, "title": doc["title"], "current": current, "proposal": changes,
                "reason": str(r.get("reason") or "")[:400], "provider": res["provider"], "model": res["model"],
                "external": res["external"], "op_ref": res["ref"]}
        if not changes:
            return {"candidate": None, "message": "Il documento è già catalogato in modo coerente.", **data}
        c = self.ai.store.add_candidate("organize", data, fingerprint=f"{doc_id}:{doc['hash']}")
        return {"candidate": c or next((x for x in self.ai.store.candidates("organize") if x["data"]["doc_id"] == doc_id), None)}

    def classify_staged(self, meta: dict, approved: bool = False, override: Optional[dict] = None) -> dict:
        """AI proposal (tower, type, category, tags) for a file still in the Ingestion Chamber.

        Only a proposal: nothing is written. The file is not yet a document, so it is
        treated as a new source going through the same privacy guard as every operation."""
        from ..towers import TOWERS
        text = (meta.get("body") or "")[:6000]
        if not text.strip():
            raise ValueError("Il file non contiene testo da analizzare.")
        source = {"title": meta.get("filename") or "file", "text": text, "type": meta.get("suggested_type"),
                  "section": meta.get("suggested_section"), "source": "import"}
        castle = getattr(self.ai, "castle", None)
        buildings = {k: (v["label"], v["description"]) for k, v in TOWERS.items()}
        if castle is not None:
            for st in castle.structures():
                buildings.setdefault(st["slug"], (st["name"], st.get("description") or ""))
        towers = "; ".join(f"{k} = {n}: {d}" for k, (n, d) in buildings.items())
        schema = {**CLASSIFY_SCHEMA, "properties": {**CLASSIFY_SCHEMA["properties"],
                                                    "tower": {"type": "string", "enum": list(buildings)}}}
        user = (f"{format_sources([source])}\n\nFile «{meta.get('filename')}» in attesa di archiviazione.\n"
                f"Edifici disponibili: {towers}\n"
                "Proponi l'edificio più adatto, il tipo di documento, una categoria e al massimo 6 tag. "
                "Motiva in una frase citando il contenuto. Non inventare informazioni che il file non contiene.")
        res = self.ai.complete("fast", "classifica.importazione", "Sei un archivista preciso. Rispondi in italiano.",
                               user, [source], approved, schema, override, max_tokens=500)
        r: dict[str, Any] = res["data"] if isinstance(res["data"], dict) else {}
        tower = r.get("tower") if r.get("tower") in buildings else None
        tags = [str(t).strip().lstrip("#").lower() for t in (r.get("tags") or []) if str(t).strip()][:6]
        return {"tower": tower, "type": r.get("type"), "category": r.get("category") or None, "tags": tags,
                "reason": str(r.get("reason") or "")[:400], "provider": res["provider"], "model": res["model"],
                "external": res["external"], "origin": "ai"}

    def organize_structure(self, name: str, description: str, building_type: str, approved: bool = False,
                           override: Optional[dict] = None) -> dict:
        """LET CALLIMACO ORGANIZE THIS STRUCTURE: a proposed internal layout for a new building.

        Callimaco sees the building's name and description and the names of the categories and
        tags already in the archive (with counts, never document text). Only a proposal: the
        user edits or accepts it in the Architect's Workshop; nothing is created here."""
        from ..castle import ROOM_KINDS
        from ..towers import _fold
        ix = self.ai.index
        live = "COALESCE(type,'') != 'system' AND archived = 0"
        cats = ix._rows(f"SELECT category AS k, count(*) AS n FROM documents WHERE {live} AND category IS NOT NULL "
                        f"GROUP BY lower(category) ORDER BY n DESC LIMIT 40")
        tags = ix._rows("SELECT tag AS k, count(*) AS n FROM tags GROUP BY tag ORDER BY n DESC LIMIT 40")
        listing = ("Categorie: " + ", ".join(f"{r['k']} ({r['n']})" for r in cats) + "\n"
                   + "Tag: " + ", ".join(f"{r['k']} ({r['n']})" for r in tags))
        source = {"title": "Categorie e tag dell'archivio", "text": listing, "section": "00_SYSTEM",
                  "source": "castle", "type": "system"}
        user = (f"{format_sources([source])}\n\nNuovo edificio del castello: «{name}» ({building_type}).\n"
                f"Descrizione: {description or '(nessuna)'}\n"
                "Proponi da 3 a 8 stanze distribuite su 1-4 piani (piano 0 = piano terra), ciascuna con un tipo, "
                "una breve descrizione e 3-6 parole chiave (radici di parole, minuscole) per riconoscere i documenti. "
                "La prima stanza è l'ingresso generale. Se tra le categorie o i tag esistenti ce ne sono di pertinenti, "
                "indicali in 'categories' e 'tags'. Motiva in una frase. Non inventare documenti.")
        res = self.ai.complete("fast", "castello.organizza", "Sei Callimaco, l'archivista del castello. Rispondi in italiano.",
                               user, [source], approved, STRUCTURE_SCHEMA, override, max_tokens=900)
        r: dict[str, Any] = res["data"] if isinstance(res["data"], dict) else {}
        rooms = []
        for i, x in enumerate((r.get("rooms") or [])[:10]):
            if not isinstance(x, dict) or not str(x.get("name") or "").strip():
                continue
            rooms.append({"name": str(x["name"]).strip()[:80], "floor": max(0, min(int(x.get("floor") or 0), 5)),
                          "kind": x.get("kind") if x.get("kind") in ROOM_KINDS else "hall",
                          "description": str(x.get("description") or "")[:300],
                          "rules": {"keywords": [_fold(str(k)).strip()[:30] for k in (x.get("keywords") or []) if str(k).strip()][:8]},
                          "fallback": i == 0})
        known_c = {_fold(r_["k"]) for r_ in cats}
        known_t = {_fold(r_["k"]) for r_ in tags}
        return {"rooms": rooms,
                "categories": [c for c in (r.get("categories") or []) if _fold(str(c)) in known_c][:10],
                "tags": [t for t in (r.get("tags") or []) if _fold(str(t)) in known_t][:10],
                "reason": str(r.get("reason") or "")[:400], "provider": res["provider"], "model": res["model"],
                "external": res["external"], "origin": "ai"}

    def accept_organize(self, cid: str, fields: Optional[list[str]] = None) -> dict:
        c = self.ai.store.candidate(cid)
        if not c or c["kind"] != "organize" or c["status"] != "pending":
            raise KeyError(cid)
        prop = c["data"]["proposal"]
        chosen = {k: v for k, v in prop.items() if fields is None or k in fields}
        if "type" in chosen:
            try:
                KType(chosen["type"])
            except ValueError:
                chosen.pop("type")
        doc = self.ai.knowledge.patch(c["data"]["doc_id"], chosen, reason="Catalogazione proposta dall'AI e approvata",
                                      action="update")
        self.ai.store.update_candidate(cid, "accepted", {**c["data"], "applied": chosen})
        if c["data"].get("op_ref"):
            self.ai.store.set_audit_outcome(c["data"]["op_ref"], "accepted")
        return doc

    def reject(self, cid: str) -> None:
        c = self.ai.store.candidate(cid)
        if not c:
            raise KeyError(cid)
        self.ai.store.update_candidate(cid, "rejected")
        if c["data"].get("op_ref"):
            self.ai.store.set_audit_outcome(c["data"]["op_ref"], "rejected")

    def save_result(self, title: str, text: str, sources: list[dict], kind: str) -> dict:
        """Owner's explicit choice to keep a generated summary/analysis as a document."""
        refs = "\n".join(f"- [{s['n']}] [[{s['doc_id']}|{s['title']}]]" + (f" — {s['heading']}" if s.get("heading") else "")
                         for s in sources)
        body = (f"> Testo generato dall'AI a partire dalle fonti elencate. Non è una conoscenza confermata.\n\n"
                f"{text}\n\n## Fonti\n\n{refs}\n")
        related = list(dict.fromkeys(s["doc_id"] for s in sources))[:20]
        return self.ai.knowledge.create(DocumentIn(
            title=title[:200], type=KType.knowledge, subfolder="sintesi", source=f"ai:{kind}",
            confidence=Confidence.inferred, tags=["sintesi-ai"],
            related=[{"id": r, "rel": "derived_from"} for r in related], body=body,
        ), action="create", reason="Sintesi AI salvata dal proprietario")
