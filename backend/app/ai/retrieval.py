"""Chunk index and hybrid retrieval.

Synchronisation follows the main index (which follows the vault): a document whose
content hash changed is re-chunked, a removed document loses its chunks, and
vectors are keyed by chunk content hash so unchanged text is never re-embedded.
Everything here is rebuildable from the Markdown files.

Retrieval fuses several signals with reciprocal rank fusion (RRF):

1. keyword — FTS5/BM25 over chunks, with OR semantics on meaningful words so
   natural-language questions still match;
2. vector  — cosine similarity with the active embedder;
3. metadata filters — type, section, tags, dates, source, confidence, project;
4. relationships — documents linked to the best hits get a smaller boost.

Every result says *why* it was retrieved.
"""
from __future__ import annotations

import json
import re
import sqlite3
from typing import Any, Optional

from .chunking import Chunk, chunk_markdown, context_line
from .embeddings import BUILTIN, STOP, Embedder, from_blob, normalize, to_blob, top_k
from .store import AIStore
from ..storage import sha

SKIP_SECTIONS = {"00_SYSTEM"}
RRF_K = 60
MAX_PER_DOC = 3
# Minimum cosine for a vector-only hit to count as relevant.
MIN_SIM = {"builtin": 0.16, "provider": 0.30}

DOC_FIELDS = ("path, id, title, type, section, category, status, confidence, source, created, updated, "
              "event_date, tags, archived, hash, body, frontmatter, tower")


def keyword_query(q: str) -> Optional[str]:
    words = [w for w in re.findall(r"\w+", normalize(q), flags=re.UNICODE) if w not in STOP and len(w) > 1]
    if not words:
        return None
    return " OR ".join(f'"{w}"*' for w in dict.fromkeys(words))


# Words in a question that name a kind of document ("a quali progetti…", "quali idee…").
# Matching documents of that type join the ranking even when they share no words with
# the question; the reason says so. Patterns are Italian stems, matched on word starts.
TYPE_INTENT: list[tuple[str, str, str]] = [
    (r"progett", "project", "progetto"), (r"ide[ae]\b", "idea", "idea"), (r"ipotes", "hypothesis", "ipotesi"),
    (r"decision|decis[oi]\b|ho decis", "decision", "decisione"), (r"competenz|abilit[aà]", "skill", "competenza"),
    (r"obiettiv|traguard", "goal", "obiettivo"), (r"preferenz|preferisc", "preference", "preferenza"),
    (r"convinzion", "belief", "convinzione"), (r"opinion", "opinion", "opinione"),
    (r"esperienz", "experience", "esperienza"), (r"person[ae]\b|contatt", "person", "persona"),
]
ACTIVE = {"active", "in_progress", "planning", "planned"}


def type_intent(q: str) -> list[tuple[str, str]]:
    ql = normalize(q)
    return [(t, lab) for pat, t, lab in TYPE_INTENT if re.search(r"\b(?:" + pat + ")", ql)]


class Retriever:
    def __init__(self, store: AIStore, index):
        self.store = store
        self.index = index

    # -- documents ---------------------------------------------------------------
    def docs(self, with_body: bool = False) -> dict[str, dict]:
        out = {}
        fields = DOC_FIELDS if with_body else DOC_FIELDS.replace(" body,", "")
        for d in self.index._rows(f"SELECT {fields} FROM documents"):
            if d["section"] in SKIP_SECTIONS or (d.get("type") or "") == "system":
                continue
            out[d["id"]] = d
        return out

    def doc_meta(self, doc_id: str) -> Optional[dict]:
        rows = self.index._rows(f"SELECT {DOC_FIELDS} FROM documents WHERE id=?", (doc_id,))
        return rows[0] if rows else None

    # -- synchronisation -----------------------------------------------------------
    def sync(self) -> dict:
        docs = self.docs()
        have = {r["doc_id"]: r for r in self.store.rows("SELECT doc_id, path, doc_hash FROM chunks GROUP BY doc_id")}
        changed = removed = 0
        with self.store.lock:
            c = self.store.conn
            for doc_id, row in have.items():
                d = docs.get(doc_id)
                if not d or d["hash"] != row["doc_hash"] or d["path"] != row["path"]:
                    c.execute("DELETE FROM chunks_fts WHERE chunk_id IN (SELECT chunk_id FROM chunks WHERE doc_id=?)", (doc_id,))
                    c.execute("DELETE FROM chunks WHERE doc_id=?", (doc_id,))
                    if not d:
                        removed += 1
            for doc_id, d in docs.items():
                if doc_id in have and have[doc_id]["doc_hash"] == d["hash"] and have[doc_id]["path"] == d["path"]:
                    continue
                body = self.index.scalar("SELECT body FROM documents WHERE id=?", (doc_id,)) or ""
                pieces = chunk_markdown(body)
                if not pieces:  # a document with no text is still findable by its title/metadata
                    pieces = [Chunk(0, "", d["title"], 0, 0)]
                for p in pieces:
                    cid = f"{doc_id}#{p.ordinal}"
                    ctx = context_line(d, p.heading)
                    chash = sha((ctx + "\n" + p.text).encode("utf-8"))
                    c.execute("INSERT OR REPLACE INTO chunks VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                              (cid, doc_id, d["path"], d["hash"], p.ordinal, p.heading, p.text, ctx, chash,
                               p.start_line, p.end_line))
                    c.execute("INSERT INTO chunks_fts (chunk_id, heading, text) VALUES (?,?,?)",
                              (cid, f"{d['title']} {p.heading}", p.text))
                changed += 1
            # garbage-collect vectors of text that no longer exists
            c.execute("DELETE FROM vectors WHERE chash NOT IN (SELECT chash FROM chunks)")
            c.commit()
        return {"documents": len(docs), "changed": changed, "removed": removed}

    def rebuild(self) -> dict:
        with self.store.lock:
            self.store.conn.execute("DELETE FROM chunks")
            self.store.conn.execute("DELETE FROM chunks_fts")
            self.store.conn.execute("DELETE FROM vectors")
            self.store.conn.commit()
        return self.sync()

    def pending(self, embedder: Embedder) -> list[dict]:
        return self.store.rows(
            "SELECT DISTINCT c.chash, c.context, c.text FROM chunks c "
            "LEFT JOIN vectors v ON v.chash = c.chash AND v.embedder = ? WHERE v.chash IS NULL", (embedder.id,))

    def embed_pending(self, embedder: Embedder, limit: Optional[int] = None) -> int:
        todo = self.pending(embedder)
        if limit:
            todo = todo[:limit]
        done = 0
        for i in range(0, len(todo), 64):
            batch = todo[i:i + 64]
            vecs = embedder.embed([f"{r['context']}\n{r['text']}" for r in batch])
            with self.store.lock:
                for r, v in zip(batch, vecs):
                    self.store.conn.execute("INSERT OR REPLACE INTO vectors VALUES (?,?,?,?)",
                                            (r["chash"], embedder.id, len(v), to_blob(v)))
                self.store.conn.commit()
            done += len(batch)
        return done

    def stats(self, embedder: Embedder) -> dict:
        total = self.store.one("SELECT count(*) AS n, count(DISTINCT doc_id) AS d FROM chunks") or {"n": 0, "d": 0}
        emb = self.store.one(
            "SELECT count(DISTINCT c.chash) AS n FROM chunks c JOIN vectors v ON v.chash=c.chash AND v.embedder=?",
            (embedder.id,)) or {"n": 0}
        distinct = self.store.one("SELECT count(DISTINCT chash) AS n FROM chunks") or {"n": 0}
        return {"chunks": total["n"], "documents": total["d"], "embedded": emb["n"], "distinct": distinct["n"]}

    # -- filters -------------------------------------------------------------------
    def _allowed(self, docs: dict[str, dict], f: dict) -> set[str]:
        ids = set()
        project = f.get("project")
        project_ids: set[str] = set()
        if project:
            project_ids = {project} | self.neighbours(project)
        for doc_id, d in docs.items():
            if not f.get("include_archived") and d.get("archived"):
                continue
            if f.get("types") and d.get("type") not in f["types"]:
                continue
            if f.get("sections") and d.get("section") not in f["sections"]:
                continue
            if f.get("towers") and d.get("tower") not in f["towers"]:
                continue
            if f.get("category") and (d.get("category") or "").lower() != f["category"].lower():
                continue
            if f.get("confidence") and d.get("confidence") not in f["confidence"]:
                continue
            if f.get("source") and not (d.get("source") or "").startswith(f["source"]):
                continue
            if f.get("tags") and not set(f["tags"]) & set(d.get("tags") or []):
                continue
            date = d.get("event_date") or d.get("created") or ""
            if f.get("date_from") and date and date < f["date_from"]:
                continue
            if f.get("date_to") and date and date > f["date_to"]:
                continue
            if project and doc_id not in project_ids:
                continue
            ids.add(doc_id)
        return ids

    def neighbours(self, doc_id: str) -> set[str]:
        d = self.index.get_by_id(doc_id)
        if not d:
            return set()
        out = set()
        for link in self.index.outgoing(d["path"]):
            if link.get("doc"):
                out.add(link["doc"]["id"])
        for b in self.index.backlinks(d):
            out.add(b["id"])
        out.discard(doc_id)
        return out

    # -- search ----------------------------------------------------------------------
    def keyword(self, q: str, limit: int = 40) -> list[tuple[str, float]]:
        fts = keyword_query(q)
        if not fts:
            return []
        try:
            rows = self.store.rows(
                "SELECT chunk_id, bm25(chunks_fts, 0, 4.0, 1.0) AS s FROM chunks_fts WHERE chunks_fts MATCH ? "
                "ORDER BY s LIMIT ?", (fts, limit))
        except sqlite3.OperationalError:
            return []
        return [(r["chunk_id"], -r["s"]) for r in rows]

    def vector(self, qvec: list[float], embedder: Embedder, limit: int = 40) -> list[tuple[str, float]]:
        items = self.store.rows(
            "SELECT c.chunk_id, v.vec FROM chunks c JOIN vectors v ON v.chash = c.chash AND v.embedder = ?",
            (embedder.id,))
        return top_k(qvec, [(r["chunk_id"], r["vec"]) for r in items], limit)

    def search(self, q: str, k: int = 8, mode: str = "hybrid", filters: Optional[dict] = None,
               embedder: Optional[Embedder] = None, qvec: Optional[list[float]] = None) -> list[dict]:
        """Return up to `k` passages with document metadata, score and reasons."""
        f = filters or {}
        embedder = embedder or BUILTIN
        docs = self.docs()
        allowed = self._allowed(docs, f)
        if not allowed:
            return []
        scores: dict[str, float] = {}
        reasons: dict[str, list[str]] = {}
        sims: dict[str, float] = {}

        kw = self.keyword(q) if mode in ("hybrid", "keyword") else []
        kw = [(cid, s) for cid, s in kw if cid.split("#", 1)[0] in allowed]
        for rank, (cid, _) in enumerate(kw):
            scores[cid] = scores.get(cid, 0) + 1.0 / (RRF_K + rank)
            reasons.setdefault(cid, []).append("parole della domanda presenti nel testo")

        if mode in ("hybrid", "semantic"):
            if qvec is None:
                qvec = embedder.embed([q])[0]
            floor = MIN_SIM["builtin" if embedder.id.startswith("builtin") else "provider"]
            vs = [(cid, s) for cid, s in self.vector(qvec, embedder, 60) if cid.split("#", 1)[0] in allowed]
            for rank, (cid, sim) in enumerate(vs):
                sims[cid] = sim
                if sim < floor:
                    continue
                scores[cid] = scores.get(cid, 0) + 1.0 / (RRF_K + rank)
                label = "significato simile" if not embedder.id.startswith("builtin") else "formulazione simile"
                reasons.setdefault(cid, []).append(f"{label} ({sim:.2f})")

        # documents of the type the question asks about
        intent = type_intent(q) if mode == "hybrid" else []
        if intent:
            wants_current = bool(re.search(r"\b(sto|stai|attual|in corso|attiv|adesso|ora)\b", normalize(q)))
            for typ, lab in intent:
                cands = [d for did, d in docs.items() if did in allowed and d.get("type") == typ]
                def best_chunk(did: str) -> tuple[Optional[str], float]:
                    c = [(cid, s) for cid, s in sims.items() if cid.startswith(did + "#")]
                    if c:
                        return max(c, key=lambda x: x[1])
                    r = self.store.one("SELECT chunk_id FROM chunks WHERE doc_id=? ORDER BY start_line LIMIT 1", (did,))
                    return (r["chunk_id"] if r else None), 0.0
                scored = []
                for d in cands:
                    cid, sim = best_chunk(d["id"])
                    if cid:
                        active = (d.get("status") or "") in ACTIVE
                        scored.append((cid, (active if wants_current else 0, sim, d.get("updated") or ""), active))
                scored.sort(key=lambda x: x[1], reverse=True)
                for rank, (cid, _, active) in enumerate(scored[:8]):
                    scores[cid] = scores.get(cid, 0) + 1.0 / (RRF_K + rank)
                    why = f"è un documento di tipo «{lab}», come chiesto"
                    reasons.setdefault(cid, []).append(why + (" (in corso)" if wants_current and active else ""))

        ranked = sorted(scores.items(), key=lambda x: -x[1])
        # relationship boost: neighbours of the top documents
        if ranked and mode == "hybrid":
            top_docs = list(dict.fromkeys(cid.split("#", 1)[0] for cid, _ in ranked[:4]))
            for td in top_docs[:3]:
                for nb in self.neighbours(td):
                    if nb not in allowed:
                        continue
                    nb_chunks = [cid for cid, _ in ranked if cid.startswith(nb + "#")]
                    if nb_chunks:
                        scores[nb_chunks[0]] += 0.25 / RRF_K
                        reasons.setdefault(nb_chunks[0], []).append(f"collegato a «{docs[td]['title']}»")
                    else:
                        best = max(((cid, s) for cid, s in sims.items() if cid.startswith(nb + "#")),
                                   key=lambda x: x[1], default=None)
                        if best and best[1] >= MIN_SIM["builtin"] / 2:
                            scores[best[0]] = 0.5 / (RRF_K + 20)
                            reasons.setdefault(best[0], []).append(f"collegato a «{docs[td]['title']}»")
            ranked = sorted(scores.items(), key=lambda x: -x[1])

        out, per_doc, seen_text = [], {}, set()
        for cid, score in ranked:
            row = self.store.one("SELECT * FROM chunks WHERE chunk_id=?", (cid,))
            if not row or row["chash"] in seen_text:
                continue
            d = docs.get(row["doc_id"])
            if not d:
                continue
            if per_doc.get(row["doc_id"], 0) >= MAX_PER_DOC:
                continue
            per_doc[row["doc_id"]] = per_doc.get(row["doc_id"], 0) + 1
            seen_text.add(row["chash"])
            out.append({
                "chunk_id": cid, "doc_id": row["doc_id"], "title": d["title"], "type": d.get("type"),
                "section": d.get("section"), "path": d["path"], "heading": row["heading"] or "",
                "text": row["text"], "start_line": row["start_line"], "end_line": row["end_line"],
                "confidence": d.get("confidence"), "created": d.get("created"), "event_date": d.get("event_date"),
                "source": d.get("source"), "tags": d.get("tags") or [], "frontmatter": d.get("frontmatter") or {},
                "tower": d.get("tower"), "score": round(score * 1000, 2), "similarity": round(sims[cid], 3) if cid in sims else None,
                "reasons": reasons.get(cid, []),
            })
            if len(out) >= k:
                break
        return out

    def doc_vector(self, doc_id: str, embedder: Embedder) -> Optional[list[float]]:
        """Mean of a document's chunk vectors (for similarity between documents)."""
        rows = self.store.rows(
            "SELECT v.vec FROM chunks c JOIN vectors v ON v.chash=c.chash AND v.embedder=? WHERE c.doc_id=?",
            (embedder.id, doc_id))
        if not rows:
            return None
        vecs = [from_blob(r["vec"]) for r in rows]
        dim = len(vecs[0])
        mean = [sum(v[i] for v in vecs) / len(vecs) for i in range(dim)]
        n = sum(x * x for x in mean) ** 0.5 or 1.0
        return [x / n for x in mean]

    def doc_vectors(self, embedder: Embedder) -> dict[str, list[float]]:
        rows = self.store.rows(
            "SELECT c.doc_id, v.vec FROM chunks c JOIN vectors v ON v.chash=c.chash AND v.embedder=?", (embedder.id,))
        acc: dict[str, list] = {}
        for r in rows:
            acc.setdefault(r["doc_id"], []).append(from_blob(r["vec"]))
        out = {}
        for doc_id, vecs in acc.items():
            dim = len(vecs[0])
            mean = [sum(v[i] for v in vecs) / len(vecs) for i in range(dim)]
            n = sum(x * x for x in mean) ** 0.5 or 1.0
            out[doc_id] = [x / n for x in mean]
        return out

    def chunks_of(self, doc_id: str) -> list[dict]:
        return self.store.rows("SELECT * FROM chunks WHERE doc_id=? ORDER BY ordinal", (doc_id,))


def as_json(v: Any) -> str:
    return json.dumps(v, ensure_ascii=False)
