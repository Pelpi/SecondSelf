"""Suggested relationships and graph exploration.

Suggestions start locally: documents whose content is close (document vectors)
and that are not linked yet become candidates, with the best-matching pair of
passages and shared tags as evidence. Optionally a model can review a candidate
to name the relationship type and explain it; that call goes through the privacy
guard like any other. Nothing becomes a link until the owner accepts it.

Exploration functions only read the real graph (explicit relations and wiki
links) and real metadata: nothing is invented to make the graph look richer.
"""
from __future__ import annotations

import re
from collections import Counter, defaultdict, deque
from typing import Optional

from ..schema import RELATION_TYPES
from .embeddings import STOP, cosine, from_blob, normalize
from .privacy import is_private
from .service import AI

THRESHOLD = {"builtin": 0.42, "provider": 0.62}

REVIEW_SCHEMA = {
    "type": "object",
    "properties": {
        "relation": {"type": "string", "enum": RELATION_TYPES + ["none"]},
        "direction": {"type": "string", "enum": ["a_to_b", "b_to_a"]},
        "explanation": {"type": "string"},
        "confidence": {"type": "number"},
    },
    "required": ["relation", "explanation", "confidence"],
}

REVIEW_SYSTEM = """Ti vengono mostrati due documenti della biblioteca personale del proprietario con i passaggi
più simili. Decidi se esiste una relazione reale e utile tra i due, e quale tipo:
related, part_of, supports, contradicts, affects, uses, involves, inspired_by, depends_on, derived_from, mentions.
Rispondi "none" se la somiglianza è superficiale. Spiega in una o due frasi, citando i passaggi.
Non inventare informazioni che non sono nei passaggi."""


def _content_words(d: dict) -> dict[str, str]:
    """Meaningful words of a document (title and body, not its section headings, which
    usually come from a template), cut to a 6-letter stem."""
    body = "\n".join(ln for ln in (d.get("body") or "").splitlines() if not ln.lstrip().startswith("#"))
    text = normalize(f"{d.get('title') or ''} {body}")
    out: dict[str, str] = {}
    for w in re.findall(r"[a-z]{5,}", text):
        if w not in STOP:
            out.setdefault(w[:6], w)
    return out


class Relations:
    def __init__(self, ai: AI):
        self.ai = ai

    def _links(self) -> set[frozenset]:
        g = self.ai.index.graph(include_archived=True)
        return {frozenset((e["source"], e["target"])) for e in g["edges"]}

    def suggest(self, doc_id: Optional[str] = None, limit: int = 15) -> dict:
        emb = self.ai.embedder()
        self.ai.sync()
        vecs = self.ai.retriever.doc_vectors(emb)
        docs = self.ai.retriever.docs(with_body=True)
        lexical = emb.id.startswith("builtin")
        words = {k: _content_words(d) for k, d in docs.items()} if lexical else {}
        if words:  # words found in many documents (template headings, common verbs) say nothing
            df = Counter(w for ws in words.values() for w in ws)
            common_cut = max(3, len(words) // 6)
            words = {k: {st: w for st, w in ws.items() if df[st] <= common_cut} for k, ws in words.items()}
        vecs = {k: v for k, v in vecs.items() if k in docs and not docs[k].get("archived")
                and not (docs[k].get("frontmatter") or {}).get("memory")}
        linked = self._links()
        floor = THRESHOLD["builtin" if emb.id.startswith("builtin") else "provider"]
        pending = {c["fingerprint"] for c in self.ai.store.candidates("relation", status=None)}
        ids = [doc_id] if doc_id else list(vecs)
        pairs = []
        for a in ids:
            if a not in vecs:
                continue
            for b, vb in vecs.items():
                if a == b or (not doc_id and b <= a):
                    continue
                if frozenset((a, b)) in linked:
                    continue
                sim = cosine(vecs[a], vb)
                if sim >= floor and lexical:
                    # a lexical index on short notes finds spelling, not meaning: ask for shared
                    # words or tags as well before proposing anything
                    shared_tags = set(docs[a].get("tags") or []) & set(docs[b].get("tags") or [])
                    if len(words[a].keys() & words[b].keys()) < 2 and not shared_tags:
                        continue
                if sim >= floor:
                    pairs.append((sim, a, b))
        pairs.sort(reverse=True)
        created = []
        for sim, a, b in pairs:
            fp = "|".join(sorted((a, b)))
            if fp in pending:
                continue
            ev = self._evidence(a, b, emb)
            da, db = docs[a], docs[b]
            shared = sorted(set(da.get("tags") or []) & set(db.get("tags") or []))
            expl = []
            if shared:
                expl.append("Condividono i tag " + ", ".join(f"#{t}" for t in shared) + ".")
            common = sorted(words[a][st] for st in words[a].keys() & words[b].keys())[:6] if lexical else []
            if common:
                expl.append("Usano le stesse parole: " + ", ".join(common) + ".")
            if ev:
                expl.append(f"I passaggi più vicini hanno una somiglianza di {ev['similarity']:.2f}.")
            if da.get("section") != db.get("section"):
                expl.append("Appartengono a sezioni diverse della biblioteca.")
            data = {"source": a, "source_title": da["title"], "source_type": da.get("type"),
                    "target": b, "target_title": db["title"], "target_type": db.get("type"),
                    "relation": "related", "confidence": round(sim, 3), "explanation": " ".join(expl),
                    "evidence": ev, "shared_tags": shared, "method": f"locale ({emb.label})", "reviewed_by": None}
            c = self.ai.store.add_candidate("relation", data, fingerprint=fp)
            if c:
                created.append(c)
                pending.add(fp)
            if len(created) >= limit:
                break
        return {"created": created, "embedder": emb.label, "threshold": floor}

    def _evidence(self, a: str, b: str, emb) -> Optional[dict]:
        rows = self.ai.store.rows(
            "SELECT c.doc_id, c.chunk_id, c.heading, c.text, v.vec FROM chunks c JOIN vectors v "
            "ON v.chash=c.chash AND v.embedder=? WHERE c.doc_id IN (?, ?)", (emb.id, a, b))
        ca = [r for r in rows if r["doc_id"] == a]
        cb = [r for r in rows if r["doc_id"] == b]
        best = None
        for x in ca:
            vx = from_blob(x["vec"])
            for y in cb:
                s = cosine(vx, from_blob(y["vec"]))
                if not best or s > best[0]:
                    best = (s, x, y)
        if not best:
            return None
        s, x, y = best
        return {"similarity": round(s, 3),
                "source_passage": {"chunk_id": x["chunk_id"], "heading": x["heading"], "text": x["text"][:600]},
                "target_passage": {"chunk_id": y["chunk_id"], "heading": y["heading"], "text": y["text"][:600]}}

    def review(self, cid: str, approved: bool = False, override: Optional[dict] = None) -> dict:
        """Ask a model to qualify a pending suggestion (type + explanation). Still a proposal."""
        c = self.ai.store.candidate(cid)
        if not c or c["kind"] != "relation" or c["status"] != "pending":
            raise KeyError(cid)
        d = c["data"]
        ev = d.get("evidence") or {}
        docs = self.ai.retriever.docs()
        srcs = []
        for key, pas in (("source", ev.get("source_passage")), ("target", ev.get("target_passage"))):
            meta = docs.get(d[key]) or {}
            srcs.append({"doc_id": d[key], "title": d[f"{key}_title"], "section": meta.get("section"),
                         "frontmatter": meta.get("frontmatter"), "text": (pas or {}).get("text", "")})
        p, _ = self.ai.route("fast", override)
        if not p.local and any(is_private(s, self.ai.config.data["excluded_sections"]) for s in srcs):
            raise ValueError("Uno dei due documenti è privato o in una sezione esclusa.")
        user = (f"Documento A: «{d['source_title']}» (tipo {d.get('source_type')})\nPassaggio A:\n{srcs[0]['text']}\n\n"
                f"Documento B: «{d['target_title']}» (tipo {d.get('target_type')})\nPassaggio B:\n{srcs[1]['text']}")
        res = self.ai.complete("fast", "grafo.revisione_relazione", REVIEW_SYSTEM, user, srcs, approved,
                               REVIEW_SCHEMA, override, max_tokens=600)
        r = res["data"] if isinstance(res["data"], dict) else {}
        rel = r.get("relation") if r.get("relation") in RELATION_TYPES + ["none"] else "related"
        if rel != "none" and r.get("direction") == "b_to_a":
            d["source"], d["target"] = d["target"], d["source"]
            d["source_title"], d["target_title"] = d["target_title"], d["source_title"]
            d["source_type"], d["target_type"] = d["target_type"], d["source_type"]
            if ev:
                ev["source_passage"], ev["target_passage"] = ev.get("target_passage"), ev.get("source_passage")
        d.update(relation=rel, explanation=str(r.get("explanation") or d["explanation"])[:600],
                 ai_confidence=r.get("confidence"), reviewed_by=f"{res['provider']} · {res['model']}",
                 external=res["external"], op_ref=res["ref"])
        self.ai.store.update_candidate(cid, data=d)
        return self.ai.store.candidate(cid)

    def accept(self, cid: str, relation: Optional[str] = None) -> dict:
        c = self.ai.store.candidate(cid)
        if not c or c["kind"] != "relation" or c["status"] != "pending":
            raise KeyError(cid)
        rel = relation or c["data"]["relation"]
        if rel == "none" or rel not in RELATION_TYPES:
            rel = "related"
        doc = self.ai.knowledge.add_relation(c["data"]["source"], c["data"]["target"], rel)
        self.ai.store.update_candidate(cid, "accepted", {**c["data"], "relation": rel})
        if c["data"].get("op_ref"):
            self.ai.store.set_audit_outcome(c["data"]["op_ref"], "accepted")
        return doc

    def reject(self, cid: str) -> None:
        c = self.ai.store.candidate(cid)
        if not c or c["kind"] != "relation":
            raise KeyError(cid)
        self.ai.store.update_candidate(cid, "rejected")
        if c["data"].get("op_ref"):
            self.ai.store.set_audit_outcome(c["data"]["op_ref"], "rejected")

    # -- exploration (deterministic, real data only) -------------------------------------
    def _graph(self):
        g = self.ai.index.graph()
        nodes = {n["id"]: n for n in g["nodes"]}
        adj: dict[str, set[str]] = defaultdict(set)
        for e in g["edges"]:
            adj[e["source"]].add(e["target"])
            adj[e["target"]].add(e["source"])
        return nodes, adj, g["edges"]

    def neighbourhood(self, doc_id: str, depth: int = 2) -> dict:
        nodes, adj, edges = self._graph()
        if doc_id not in nodes:
            raise KeyError(doc_id)
        dist = {doc_id: 0}
        q = deque([doc_id])
        while q:
            cur = q.popleft()
            if dist[cur] >= depth:
                continue
            for nb in adj[cur]:
                if nb not in dist:
                    dist[nb] = dist[cur] + 1
                    q.append(nb)
        keep = set(dist)
        return {"center": doc_id,
                "nodes": [{**nodes[i], "distance": dist[i]} for i in keep],
                "edges": [e for e in edges if e["source"] in keep and e["target"] in keep]}

    def bridges(self, limit: int = 15) -> dict:
        """Concepts and documents that connect the largest number of areas."""
        nodes, adj, _ = self._graph()
        tag_sections: dict[str, set[str]] = defaultdict(set)
        tag_docs: Counter = Counter()
        for r in self.ai.index._rows("SELECT t.tag, d.section, d.id FROM tags t JOIN documents d ON d.path=t.path "
                                     "WHERE d.archived=0 AND COALESCE(d.type,'') != 'system'"):
            tag_sections[r["tag"]].add(r["section"])
            tag_docs[r["tag"]] += 1
        tags = sorted(({"tag": t, "sections": sorted(s), "areas": len(s), "documents": tag_docs[t]}
                       for t, s in tag_sections.items() if len(s) > 1), key=lambda x: (-x["areas"], -x["documents"]))
        hubs = []
        for i, n in nodes.items():
            secs = {nodes[nb]["section"] for nb in adj[i] if nb in nodes} - {n["section"]}
            if secs:
                hubs.append({**n, "areas": len(secs) + 1, "connections": len(adj[i]),
                             "connected_sections": sorted(secs)})
        hubs.sort(key=lambda x: (-x["areas"], -x["connections"]))
        return {"tags": tags[:limit], "documents": hubs[:limit]}

    def cross(self, sections_a: list[str], sections_b: list[str]) -> dict:
        """Explicit connections between two groups of sections (e.g. technical vs creative)."""
        nodes, _, edges = self._graph()
        out = []
        for e in edges:
            s, t = nodes.get(e["source"]), nodes.get(e["target"])
            if not s or not t:
                continue
            if (s["section"] in sections_a and t["section"] in sections_b) or \
               (s["section"] in sections_b and t["section"] in sections_a):
                out.append({"source": s, "target": t, "rel": e["rel"]})
        shared = []
        for r in self.bridges(100)["tags"]:
            if set(r["sections"]) & set(sections_a) and set(r["sections"]) & set(sections_b):
                shared.append(r)
        return {"links": out, "shared_tags": shared}

    def ideas_to_projects(self) -> dict:
        nodes, _, edges = self._graph()
        out = []
        for e in edges:
            s, t = nodes.get(e["source"]), nodes.get(e["target"])
            if not s or not t:
                continue
            if {s.get("type"), t.get("type")} == {"idea", "project"}:
                idea, proj = (s, t) if s.get("type") == "idea" else (t, s)
                out.append({"idea": idea, "project": proj, "rel": e["rel"]})
        return {"pairs": out}

    def topics_across_projects(self, min_projects: int = 2) -> dict:
        nodes, adj, _ = self._graph()
        projects = [i for i, n in nodes.items() if n.get("type") == "project"]
        tag_rows = self.ai.index._rows("SELECT t.tag, d.id FROM tags t JOIN documents d ON d.path=t.path")
        tags_of: dict[str, set[str]] = defaultdict(set)
        for r in tag_rows:
            tags_of[r["id"]].add(r["tag"])
        topic_projects: dict[str, set[str]] = defaultdict(set)
        for p in projects:
            for tag in tags_of[p].union(*(tags_of[nb] for nb in adj[p])):
                topic_projects[tag].add(p)
        out = [{"tag": t, "projects": [{"id": p, "title": nodes[p]["title"]} for p in sorted(ps)]}
               for t, ps in topic_projects.items() if len(ps) >= min_projects]
        out.sort(key=lambda x: -len(x["projects"]))
        return {"topics": out}
