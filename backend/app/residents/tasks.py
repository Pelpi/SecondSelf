"""What the inhabitants actually do. Every task:

1. works first with deterministic tools over the index (counts, dates, links, tags, exact
   duplicates, local vectors) — these results are facts and say so;
2. optionally asks the ONE configured model for the semantic part (classification, the type
   of a link, an idea, a narrative), always with numbered sources, and checks the citations;
3. returns a traceable result: documents consulted, sources, confidence, what is known and
   what is a hypothesis; proposals go to the Notice/Quest Board, never into the vault.
"""
from __future__ import annotations

import re
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from typing import Any, Optional

from ..ai.rag import format_sources, verify_citations
from ..ai.embeddings import cosine
from . import agents
from .queue import Context, Skip, period_of, previous

STALE_DAYS = 90
QUESTION = re.compile(r"^[^#>|`\n]{12,220}\?\s*$", re.M)


# -- shared helpers -----------------------------------------------------------------------------
def all_docs(ctx: Context, with_body: bool = False, include_private: Optional[bool] = None) -> list[dict]:
    cols = ("id, title, type, section, category, status, confidence, created, updated, event_date, target_date, "
            "inbox_status, tags, word_count, hash, tower, tower_origin, path, frontmatter")
    rows = ctx.rt.index._rows(
        f"SELECT {cols}{', body' if with_body else ''} FROM documents WHERE archived=0 "
        "AND section NOT IN ('00_SYSTEM') AND COALESCE(type,'') != 'system'")
    priv = include_private if include_private is not None else ctx.settings.get("include_private_tower", False)
    rows = [r for r in rows if not (r.get("frontmatter") or {}).get("memory") and r.get("section") != "14_AI_CONTEXT"]
    if not priv:
        private = ctx.rt.castle.private_slugs()
        rows = [r for r in rows if r.get("tower") not in private]
    return rows


def ref(d: dict) -> dict:
    return {"id": d["id"], "title": d["title"], "type": d.get("type"), "section": d.get("section"),
            "tower": d.get("tower")}


def day(v: Any) -> str:
    return str(v or "")[:10]


def age_days(v: Any, today: Optional[date] = None) -> Optional[int]:
    try:
        return ((today or date.today()) - date.fromisoformat(day(v))).days
    except ValueError:
        return None


def post(ctx: Context, board: str, kind: str, title: str, body: str, data: dict, fp: str,
         confidence: Optional[float] = None) -> Optional[dict]:
    """A proposal on the Notice Board (or a suggested activity on the Quest Board). Never repeated:
    the fingerprint is unique per board, including proposals the owner already rejected."""
    n = ctx.store.add_notice(board, kind, title, body, data, ctx.job["agent"], ctx.job["id"], confidence,
                             ctx.job.get("period"), fp)
    if n:
        ctx.store.event(ctx.job["agent"], f"{board}.posted", n["id"], title)
    return n


def sources_of(ctx: Context, ids: list[str], per_doc: int = 2) -> list[dict]:
    out: list[dict] = []
    for i in ids:
        try:
            out += ctx.rt.ops._doc_sources(i, per_doc)
        except KeyError:
            continue
    return out


def graph_sets(ctx: Context) -> tuple[dict, dict[str, set[str]]]:
    g = ctx.rt.index.graph()
    nodes = {n["id"]: n for n in g["nodes"]}
    adj: dict[str, set[str]] = defaultdict(set)
    for e in g["edges"]:
        adj[e["source"]].add(e["target"])
        adj[e["target"]].add(e["source"])
    return nodes, adj


def result(summary: str, sections: list[dict], documents: list[str], confidence: float, ctx: Context,
           notices: Optional[list[dict]] = None, **extra: Any) -> dict:
    srcs = {}
    for sec in sections:
        for it in sec.get("items", []):
            for d in it.get("documents", []):
                srcs[d["id"]] = d
    return {"summary": summary, "sections": [s for s in sections if s.get("items") or s.get("text")],
            "documents": list(dict.fromkeys(documents)), "sources": list(srcs.values())[:60],
            "confidence": round(confidence, 2), "notices": [n["id"] for n in (notices or []) if n],
            "model": ctx.model_used, "model_note": ctx.model_reason, **extra}


# -- L'Archivista ------------------------------------------------------------------------------------
def archive_review(ctx: Context) -> dict:
    p = ctx.job.get("params") or {}
    ctx.progress("Leggo il catalogo della biblioteca…")
    docs = all_docs(ctx)
    by_id = {d["id"]: d for d in docs}
    seen = ctx.store.analyzed("archivist")
    new = [d for d in docs if seen.get(d["id"]) != d.get("hash")]
    if p.get("doc_ids"):
        new = [d for d in new if d["id"] in set(p["doc_ids"])]
    ctx.progress("Controllo classificazioni, duplicati e metadati…")
    f = ctx.rt.maintenance.findings()["findings"]
    keep = lambda items: [i for i in items if i.get("id") in by_id]  # noqa: E731
    sections: list[dict] = []

    new_items = []
    for d in new[:40]:
        issues = []
        if not d.get("category"):
            issues.append("nessuna categoria")
        if not d.get("tags"):
            issues.append("nessun tag")
        if (d.get("word_count") or 0) < 12:
            issues.append("testo quasi assente")
        if d.get("tower_origin") in ("default", "fallback"):
            issues.append("collocazione nel castello decisa per esclusione")
        if issues:
            new_items.append({"title": d["title"], "why": "Nuovo o modificato: " + ", ".join(issues) + ".",
                              "documents": [ref(d)]})
    sections.append({"key": "new", "title": "Nuovi contenuti da sistemare", "items": new_items})

    dups = [x for x in f["duplicates"] if x["a"]["id"] in by_id and x["b"]["id"] in by_id]
    sections.append({"key": "duplicates", "title": "Possibili duplicati", "items": [
        {"title": f"«{x['a']['title']}» e «{x['b']['title']}»", "why": x["why"],
         "documents": [ref(by_id[x["a"]["id"]]), ref(by_id[x["b"]["id"]])]} for x in dups[:10]]})
    sections.append({"key": "incomplete", "title": "Documenti incompleti", "items": [
        {"title": i["title"], "why": i["why"], "documents": [ref(by_id[i["id"]])]} for i in keep(f["incomplete"])[:10]]})

    missing = []
    for d in docs:
        miss = [label for key, label in (("category", "categoria"), ("type", "tipo")) if not d.get(key)]
        if not d.get("tags"):
            miss.append("tag")
        if d.get("type") == "project" and (d.get("status") or "unknown") == "unknown":
            miss.append("stato del progetto")
        if miss:
            missing.append({"title": d["title"], "why": "Manca: " + ", ".join(miss) + ".", "documents": [ref(d)]})
    sections.append({"key": "metadata", "title": "Metadati mancanti", "items": missing[:12],
                     "total": len(missing)})

    cats = Counter(d["category"] for d in docs if d.get("category"))
    total = sum(cats.values())
    overloaded = [{"title": c, "why": f"{n} documenti su {total} ({n * 100 // max(total, 1)}%): "
                                      "potrebbe essere divisa in sottocategorie.", "documents": []}
                  for c, n in cats.most_common() if n >= 25 and total >= 20 and n / total > 0.3]
    sections.append({"key": "overloaded", "title": "Categorie sovraccariche", "items": overloaded})

    tag_docs: dict[str, list[dict]] = defaultdict(list)
    for d in docs:
        for t in d.get("tags") or []:
            tag_docs[t].append(d)
    titles = {d["title"].lower() for d in docs}
    collections = []
    for t, ds in sorted(tag_docs.items(), key=lambda kv: -len(kv[1])):
        cats_t = {d.get("category") for d in ds if d.get("category")}
        if len(ds) >= 4 and len(cats_t) >= 2 and t.lower() not in titles:
            collections.append({"title": f"#{t}", "why": f"{len(ds)} documenti in {len(cats_t)} categorie diverse "
                                                         "condividono questo tag: possibile collezione.",
                                "documents": [ref(d) for d in ds[:6]]})
    sections.append({"key": "collections", "title": "Collezioni possibili", "items": collections[:5]})

    # semantic step: catalogue proposals for new, uncatalogued documents (existing proposal system)
    notices: list[dict] = []
    ok, why = ctx.can_use_model()
    ctx.model_reason = None if ok else why
    proposals = []
    if ok:
        todo = [d for d in new if (not d.get("category") or not d.get("tags")) and (d.get("word_count") or 0) >= 12]
        for d in todo[:int(p.get("max_model_docs", 2))]:
            ctx.progress(f"Propongo una catalogazione per «{d['title']}»…")
            try:
                out = ctx.guarded(ctx.rt.ops.organize, d["id"])
            except (ValueError, KeyError):
                continue
            if out is None:
                break             # model unavailable: the rest of the review is still valid
            c = out.get("candidate")
            if c:
                proposals.append(c)
                notices.append(post(ctx, "notice", "proposal", f"Catalogazione proposta per «{d['title']}»",
                                    (c["data"].get("reason") or "").strip(),
                                    {"organize_candidate": c["id"], "documents": [ref(d)],
                                     "proposal": c["data"].get("proposal"), "agent_note": "Proposta del modello: "
                                     "accettandola il documento viene aggiornato."},
                                    f"organize:{d['id']}:{d.get('hash')}", 0.6))
    for x in dups[:3]:
        a, b = by_id[x["a"]["id"]], by_id[x["b"]["id"]]
        notices.append(post(ctx, "notice", "review", f"Possibile duplicato: «{a['title']}» e «{b['title']}»",
                            x["why"] + ". Confrontali prima di decidere: nessun documento viene unito o eliminato.",
                            {"documents": [ref(a), ref(b)], "known": [x["why"]]},
                            "dup:" + "|".join(sorted((a["id"], b["id"]))), 0.9 if "titolo" in x["why"] else 0.75))
    ctx.store.mark_analyzed("archivist", [(d["id"], d.get("hash") or "") for d in new])

    n_issues = sum(len(s["items"]) for s in sections)
    summary = (f"Ho esaminato {len(new)} documenti nuovi o modificati su {len(docs)}: "
               f"{len(new_items)} da sistemare, {len(dups)} possibili duplicati, "
               f"{len(missing)} con metadati mancanti" + (f", {len(proposals)} catalogazioni proposte" if proposals else "")
               + ".") if docs else "La biblioteca è ancora vuota: non c'è nulla da catalogare."
    if not p.get("council") and n_issues and ctx.job.get("trigger") == "manual":
        notices.append(post(ctx, "notice", "task_done", "L'Archivista ha completato la revisione", summary,
                            {"job": ctx.job["id"]}, f"done:{ctx.job['id']}"))
    return result(summary, sections, [d["id"] for d in new], 0.9, ctx, notices,
                  counts={s["key"]: s.get("total", len(s["items"])) for s in sections})


# -- Il Cartografo -------------------------------------------------------------------------------------
def map_connections(ctx: Context) -> dict:
    p = ctx.job.get("params") or {}
    docs = all_docs(ctx)
    by_id = {d["id"]: d for d in docs}
    nodes, adj = graph_sets(ctx)
    ctx.progress("Cerco somiglianze tra documenti non collegati…")
    created = ctx.rt.relations.suggest(limit=int(p.get("limit", 6)))["created"]
    created = [c for c in created if c["data"]["source"] in by_id and c["data"]["target"] in by_id]
    pending = [c for c in ctx.rt.ai.store.candidates("relation")
               if c["data"]["source"] in by_id and c["data"]["target"] in by_id]
    sections = [{"key": "links", "title": "Collegamenti possibili (da confermare)", "items": [
        {"title": f"«{c['data']['source_title']}» ↔ «{c['data']['target_title']}»",
         "why": c["data"].get("explanation") or "Contenuto simile.", "confidence": c["data"].get("confidence"),
         "documents": [ref(by_id[c["data"]["source"]]), ref(by_id[c["data"]["target"]])],
         "data": {"candidate": c["id"]}} for c in sorted(pending, key=lambda c: -(c["data"].get("confidence") or 0))[:8]]}]

    ctx.progress("Misuro ponti e concetti ricorrenti…")
    br = ctx.rt.relations.bridges(8)
    sections.append({"key": "bridges", "title": "Concetti che attraversano più aree", "items": [
        {"title": f"#{t['tag']}", "why": f"Presente in {t['areas']} aree ({', '.join(t['sections'])}), "
                                         f"{t['documents']} documenti.", "documents": []} for t in br["tags"][:6]]})
    sections.append({"key": "hubs", "title": "Documenti ponte", "items": [
        {"title": h["title"], "why": f"Collega {h['areas']} aree con {h['connections']} collegamenti espliciti.",
         "documents": [ref(by_id[h["id"]])]} for h in br["documents"][:5] if h["id"] in by_id]})

    area: dict[str, list[dict]] = defaultdict(list)
    for d in docs:
        area[d.get("category") or d.get("section") or "—"].append(d)
    weak = []
    for a, ds in area.items():
        orph = [d for d in ds if not adj.get(d["id"])]
        if len(ds) >= 3 and len(orph) / len(ds) >= 0.6:
            weak.append({"title": a, "why": f"{len(orph)} documenti su {len(ds)} senza collegamenti espliciti.",
                         "documents": [ref(d) for d in orph[:5]]})
    sections.append({"key": "weak", "title": "Aree poco collegate", "items": weak[:6]})

    pair = Counter()
    for d in docs:
        ts = sorted(set(d.get("tags") or []))
        for i, a in enumerate(ts):
            for b in ts[i + 1:]:
                pair[(a, b)] += 1
    concept = [{"a": a, "b": b, "n": n} for (a, b), n in pair.most_common(20) if n >= 2]
    topics = ctx.rt.relations.topics_across_projects()["topics"][:5]
    sections.append({"key": "topics", "title": "Temi comuni a più progetti", "items": [
        {"title": f"#{t['tag']}", "why": "Ricorre in " + ", ".join(f"«{x['title']}»" for x in t["projects"]) + ".",
         "documents": [ref(by_id[x["id"]]) for x in t["projects"] if x["id"] in by_id]} for t in topics]})

    ok, why = ctx.can_use_model()
    ctx.model_reason = None if ok else why
    reviewed = 0
    if ok:
        for c in created[:int(p.get("review", 2))]:
            ctx.progress(f"Qualifico il collegamento «{c['data']['source_title']}» ↔ «{c['data']['target_title']}»…")
            try:
                ctx.guarded(ctx.rt.relations.review, c["id"])
                reviewed += 1
            except (ValueError, KeyError):
                continue
    notices: list[dict] = []
    if not p.get("council"):
        for c in created[:3]:
            d = ctx.rt.ai.store.candidate(c["id"])["data"]
            notices.append(post(ctx, "notice", "link", f"Possibile collegamento: «{d['source_title']}» e «{d['target_title']}»",
                                d.get("explanation") or "", {"candidate": c["id"], "documents": [
                                    ref(by_id[d["source"]]), ref(by_id[d["target"]])], "relation": d.get("relation")},
                                "link:" + "|".join(sorted((d["source"], d["target"]))), d.get("confidence")))
    linked = sum(1 for d in docs if adj.get(d["id"]))
    summary = (f"Ho trovato {len(created)} nuovi collegamenti possibili ({len(pending)} in attesa di conferma)"
               + (f", {reviewed} qualificati dal modello" if reviewed else "")
               + f"; {linked} documenti su {len(docs)} hanno collegamenti espliciti, {len(weak)} aree sono poco collegate.")
    return result(summary, sections, [d["id"] for d in docs][:200], 0.8, ctx, notices,
                  concept_map=concept, explicit_edges=sum(len(v) for v in adj.values()) // 2,
                  suggested=len(pending))


# -- L'Inventrice -----------------------------------------------------------------------------------------
INVENT_SCHEMA = {"type": "object", "properties": {"proposals": {"type": "array", "items": {"type": "object", "properties": {
    "title": {"type": "string"}, "kind": {"type": "string", "enum": ["applicazione", "esperimento", "progetto", "miglioramento"]},
    "why": {"type": "string"}, "known": {"type": "string"}, "hypothesis": {"type": "string"},
    "next_step": {"type": "string"}, "citations": {"type": "array", "items": {"type": "integer"}}},
    "required": ["title", "why", "next_step", "citations"]}}}, "required": ["proposals"]}


def invent(ctx: Context) -> dict:
    p = ctx.job.get("params") or {}
    docs = all_docs(ctx)
    by_id = {d["id"]: d for d in docs}
    nodes, adj = graph_sets(ctx)
    ideas = [d for d in docs if d.get("type") == "idea"]
    projects = [d for d in docs if d.get("type") == "project" and (d.get("status") or "") in ("active", "planning")]
    vecs = {}
    try:
        vecs = ctx.rt.ai.retriever.doc_vectors(ctx.rt.ai.embedder())
    except Exception:  # noqa: BLE001 — vectors are an optional help
        vecs = {}
    pairs = []
    for i in ideas:
        for pr in projects:
            if pr["id"] in adj.get(i["id"], set()):
                continue
            shared = sorted(set(i.get("tags") or []) & set(pr.get("tags") or []))
            sim = cosine(vecs[i["id"]], vecs[pr["id"]]) if i["id"] in vecs and pr["id"] in vecs else 0.0
            if shared or sim >= 0.55:
                pairs.append({"idea": i, "project": pr, "shared": shared, "sim": round(sim, 2),
                              "score": len(shared) + sim})
    pairs.sort(key=lambda x: -x["score"])
    waiting = [i for i in ideas if not any(nodes.get(n, {}).get("type") == "project" for n in adj.get(i["id"], set()))
               and (age_days(i.get("created")) or 0) > 30]
    sections = [
        {"key": "opportunities", "title": "Idee vicine a progetti attivi", "items": [
            {"title": f"«{x['idea']['title']}» → «{x['project']['title']}»",
             "why": ("Tag in comune: " + ", ".join(f"#{t}" for t in x["shared"]) + ". " if x["shared"] else "")
                    + (f"Somiglianza del contenuto {x['sim']:.2f}." if x["sim"] else ""),
             "documents": [ref(x["idea"]), ref(x["project"])]} for x in pairs[:6]]},
        {"key": "waiting", "title": "Idee in attesa da più di un mese", "items": [
            {"title": i["title"], "why": f"Registrata il {day(i.get('created'))}, non collegata a nessun progetto.",
             "documents": [ref(i)]} for i in waiting[:6]]},
    ]
    notices: list[dict] = []
    proposals = []
    ok, why = ctx.can_use_model()
    ctx.model_reason = None if ok else why
    seeds = [x["idea"]["id"] for x in pairs[:1]] + [x["project"]["id"] for x in pairs[:1]] + [i["id"] for i in waiting[:2]]
    seeds = list(dict.fromkeys(seeds))[:3]
    if ok and seeds:
        ctx.progress("Cerco applicazioni concrete a partire dalle idee…")
        srcs = sources_of(ctx, seeds, 3)[:10]
        if srcs:
            user = (format_sources(srcs) + "\n\nCompito: proponi al massimo 2 applicazioni, esperimenti o progetti "
                    "concreti che nascono da queste fonti. Per ognuno: titolo breve, perché (citando le fonti con [n]), "
                    "cosa è noto dalle fonti, cosa è un'ipotesi, il primo passo concreto. Se le fonti non bastano, "
                    "restituisci un elenco vuoto.")
            res = ctx.complete("inventore.proposte", agents.system_prompt("inventor"), user, srcs, INVENT_SCHEMA,
                               max_tokens=900) or {}
            data = res.get("data") if isinstance(res.get("data"), dict) else {}
            for prop in (data.get("proposals") or [])[:2]:
                cites = sorted({int(c) for c in prop.get("citations") or [] if str(c).isdigit() and 1 <= int(c) <= len(srcs)})
                if not cites or not str(prop.get("title") or "").strip():
                    continue          # ungrounded: dropped
                docs_ref = list({srcs[c - 1]["doc_id"]: ref(by_id[srcs[c - 1]["doc_id"]])
                                 for c in cites if srcs[c - 1]["doc_id"] in by_id}.values())
                proposals.append({**prop, "citations": cites, "documents": docs_ref})
                notices.append(post(ctx, "notice", "proposal", f"Proposta: {prop['title'].strip()[:120]}",
                                    str(prop.get("why") or "").strip(),
                                    {"documents": docs_ref, "known": [prop.get("known")] if prop.get("known") else [],
                                     "hypotheses": [prop.get("hypothesis")] if prop.get("hypothesis") else [],
                                     "next_step": prop.get("next_step"), "kind": prop.get("kind"),
                                     "generated_by": res.get("model")},
                                    "invent:" + re.sub(r"\W+", "-", prop["title"].lower())[:60] + ":" + ",".join(
                                        sorted(d["id"] for d in docs_ref)), 0.5))
            sections.append({"key": "proposals", "title": "Proposte (ipotesi del modello, da valutare)", "items": [
                {"title": x["title"], "why": x.get("why", ""), "documents": x["documents"],
                 "data": {"next_step": x.get("next_step"), "hypothesis": x.get("hypothesis")}} for x in proposals]})
    summary = (f"{len(ideas)} idee e {len(projects)} progetti attivi esaminati: {len(pairs)} possibili incontri "
               f"idea-progetto, {len(waiting)} idee in attesa" + (f", {len(proposals)} proposte concrete" if proposals else "")
               + ".") if ideas or projects else "Non ci sono ancora idee o progetti attivi da cui partire."
    return result(summary, sections, seeds + [d["id"] for d in ideas][:50], 0.55 if proposals else 0.75, ctx, notices,
                  pairs=[{"idea": x["idea"]["id"], "project": x["project"]["id"], "shared": x["shared"], "sim": x["sim"]}
                         for x in pairs[:10]])


# -- Il Cronista -----------------------------------------------------------------------------------------------
MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre",
          "novembre", "dicembre"]


def period_range(kind: str, d: date) -> tuple[date, date, str]:
    if kind == "week":
        start = d - timedelta(days=d.weekday())
        end = start + timedelta(days=6)
        return start, end, f"Settimana dal {start.day} {MONTHS[start.month - 1]} al {end.day} {MONTHS[end.month - 1]} {end.year}"
    if kind == "month":
        start = d.replace(day=1)
        end = (start + timedelta(days=32)).replace(day=1) - timedelta(days=1)
        return start, end, f"{MONTHS[d.month - 1].capitalize()} {d.year}"
    return d, d, f"{d.day} {MONTHS[d.month - 1]} {d.year}"


TYPE_IT = {"idea": "idea", "project": "progetto", "decision": "decisione", "event": "evento", "knowledge": "conoscenza",
           "note": "nota", "person": "persona", "experience": "esperienza"}


def chronicle(ctx: Context) -> dict:
    p = ctx.job.get("params") or {}
    kind = p.get("period", "day")
    d = date.fromisoformat(p["date"]) if p.get("date") else previous(kind)
    start, end, label = period_range(kind, d)
    s, e = start.isoformat(), end.isoformat()
    period = period_of(kind, start)
    ctx.progress(f"Raccolgo gli eventi registrati: {label}…")
    docs = all_docs(ctx)
    by_id = {x["id"]: x for x in docs}
    facts: list[dict] = []

    def fact(text: str, docs_: list[dict], kind_: str) -> None:
        facts.append({"n": len(facts) + 1, "text": text, "kind": kind_, "documents": [ref(x) for x in docs_]})

    created = [x for x in docs if s <= day(x.get("created")) <= e]
    for t, group in sorted(Counter(x.get("type") or "note" for x in created).items(), key=lambda kv: -kv[1]):
        ds = [x for x in created if (x.get("type") or "note") == t]
        fact(f"{len(ds)} nuov{'i' if len(ds) > 1 else 'o/a'} document{'i' if len(ds) > 1 else 'o'} di tipo "
             f"{TYPE_IT.get(t, t)}: " + ", ".join(f"«{x['title']}»" for x in ds[:6]) + ("…" if len(ds) > 6 else "") + ".",
             ds[:6], "created")
    for x in docs:
        if x.get("type") == "decision" and s <= day(x.get("created")) <= e:
            fact(f"Decisione registrata: «{x['title']}».", [x], "decision")
        if x.get("type") == "decision" and x.get("status") == "superseded" and s <= day(x.get("updated")) <= e:
            fact(f"Decisione indicata come superata: «{x['title']}».", [x], "superseded")
        if x.get("event_date") and s <= day(x["event_date"]) <= e:
            fact(f"Evento datato in questo periodo: «{x['title']}» ({day(x['event_date'])}).", [x], "event")
        if x.get("type") == "project" and x.get("status") == "completed" and s <= day(x.get("updated")) <= e:
            fact(f"Progetto segnato come completato: «{x['title']}».", [x], "project_done")
    updated = [x for x in docs if s <= day(x.get("updated")) <= e and day(x.get("created")) < s]
    if updated:
        fact(f"{len(updated)} documenti aggiornati: " + ", ".join(f"«{x['title']}»" for x in updated[:6])
             + ("…" if len(updated) > 6 else "") + ".", updated[:6], "updated")
    acts = ctx.rt.index._rows("SELECT * FROM activity WHERE substr(at,1,10) BETWEEN ? AND ? ORDER BY at", (s, e))
    rel = [a for a in acts if a.get("action") == "relate" and a.get("doc_id") in by_id]
    if rel:
        fact(f"{len(rel)} collegamenti aggiunti tra documenti.", [by_id[a["doc_id"]] for a in rel[:6]], "relations")
    ctx.check()

    narrative, cited = None, []
    ok, why = ctx.can_use_model()
    ctx.model_reason = None if ok else why
    if ok and len(facts) >= 2 and p.get("narrative", True):
        ctx.progress("Scrivo la cronaca a partire dai fatti registrati…")
        srcs = [{"doc_id": (f["documents"][0]["id"] if f["documents"] else f"fatto-{f['n']}"), "title": f"Fatto {f['n']}",
                 "text": f["text"]} for f in facts]
        user = (format_sources(srcs) + f"\n\nCompito: scrivi la cronaca del periodo «{label}» in 1-3 brevi paragrafi, "
                "usando SOLO questi fatti e citandoli con [n]. Non aggiungere eventi, date, motivazioni o sentimenti che "
                "non sono scritti nei fatti.")
        res = ctx.complete("cronista.cronaca", agents.system_prompt("chronicler"), user, srcs, max_tokens=600)
        if res:
            narrative, cited, _invalid = verify_citations(res["text"].strip(), len(srcs))
    title = f"Cronaca · {label}"
    data = {"period_kind": kind, "start": s, "end": e, "label": label, "facts": facts, "narrative": narrative,
            "cited": cited, "agent": "chronicler", "model": ctx.model_used, "model_note": ctx.model_reason,
            "empty": not facts}
    rep = ctx.store.save_report(f"chronicle_{kind}", period, title, data, ctx.job["id"])
    notices: list[dict] = []
    if facts and not p.get("council"):
        notices.append(post(ctx, "notice", "chronicle", title, f"{len(facts)} fatti registrati nel periodo.",
                            {"report": rep["id"]}, f"chron:{kind}:{period}"))
    summary = (f"{label}: {len(facts)} fatti registrati" + (", con un racconto basato solo su di essi." if narrative else ".")
               if facts else f"{label}: nessun evento registrato nell'archivio.")
    return result(summary, [{"key": "facts", "title": label, "items": [
        {"title": f["text"], "why": "", "documents": f["documents"]} for f in facts]}],
        [x["id"] for f in facts for x in f["documents"]], 0.95, ctx, notices, report=rep["id"])


# -- La Ricercatrice ------------------------------------------------------------------------------------------
PATH_SCHEMA = {"type": "object", "properties": {
    "steps": {"type": "array", "items": {"type": "object", "properties": {
        "title": {"type": "string"}, "why": {"type": "string"}, "citations": {"type": "array", "items": {"type": "integer"}}},
        "required": ["title", "why"]}},
    "questions": {"type": "array", "items": {"type": "string"}},
    "missing": {"type": "string"}}, "required": ["steps"]}


def research_gaps(ctx: Context) -> dict:
    p = ctx.job.get("params") or {}
    docs = all_docs(ctx, with_body=True)
    by_id = {d["id"]: d for d in docs}
    by_path = {d["path"]: d for d in docs}
    ctx.progress("Cerco concetti citati ma senza documento…")
    ids = {r["id"] for r in ctx.rt.index._rows("SELECT id FROM documents")}
    titles = {r["t"] for r in ctx.rt.index._rows("SELECT lower(title) t FROM documents")}
    missing: dict[str, list[dict]] = defaultdict(list)
    for link in ctx.rt.index._rows("SELECT src_path, target FROM links"):
        t = (link["target"] or "").strip()
        if t and t not in ids and t.lower() not in titles and link["src_path"] in by_path:
            missing[t].append(by_path[link["src_path"]])
    gaps = sorted(missing.items(), key=lambda kv: -len(kv[1]))
    sections = [{"key": "missing", "title": "Concetti citati ma senza documento", "items": [
        {"title": t, "why": f"Citato in {len(ds)} document{'i' if len(ds) > 1 else 'o'} ma non esiste ancora una nota.",
         "documents": [ref(d) for d in ds[:4]]} for t, ds in gaps[:8]]}]
    questions = []
    for d in docs:
        for m in QUESTION.finditer(d.get("body") or ""):
            q = m.group(0).strip(" -*\t")
            if len(q) > 15:
                questions.append({"title": q, "why": f"Domanda scritta in «{d['title']}».", "documents": [ref(d)]})
                break
    sections.append({"key": "questions", "title": "Domande aperte nei documenti", "items": questions[:8]})
    unverified = sorted([d for d in docs if d.get("confidence") == "unverified"], key=lambda d: day(d.get("updated")))
    sections.append({"key": "unverified", "title": "Da verificare", "items": [
        {"title": d["title"], "why": f"Segnato «da verificare», aggiornato il {day(d.get('updated'))}.",
         "documents": [ref(d)]} for d in unverified[:6]]})

    notices: list[dict] = []
    for t, ds in gaps[:2]:
        if len(ds) >= 2:
            notices.append(post(ctx, "quest", "write_note", f"Scrivere una nota su «{t}»",
                                f"Il concetto è citato in {len(ds)} documenti ma non ha ancora una nota propria.",
                                {"documents": [ref(d) for d in ds[:4]], "concept": t,
                                 "known": [f"Citato in: " + ", ".join(f"«{d['title']}»" for d in ds[:4])],
                                 "next_step": f"Crea la nota «{t}» e raccogli ciò che i documenti citanti ne dicono."},
                                f"quest:concept:{t.lower()}", 0.9))
    path = None
    ok, why = ctx.can_use_model()
    ctx.model_reason = None if ok else why
    topic = p.get("topic") or (gaps[0][0] if gaps else None)
    if not topic:
        tags = Counter(t for d in unverified for t in d.get("tags") or [])
        topic = tags.most_common(1)[0][0] if tags else None
    if ok and topic:
        ctx.progress(f"Preparo un percorso di studio su «{topic}» con i documenti dell'archivio…")
        try:
            srcs = [s for s in ctx.rt.ai.retrieve(topic, k=6) if s["doc_id"] in by_id]
        except Exception:  # noqa: BLE001 — retrieval needing approval or a missing index
            srcs = []
        if len(srcs) >= 2:
            user = (format_sources(srcs) + f"\n\nCompito: proponi un percorso di studio su «{topic}» in 3-5 passi, "
                    "usando i documenti forniti (cita [n]). Aggiungi 3 domande di verifica e indica in «missing» cosa "
                    "manca nell'archivio. Non citare fonti esterne come consultate.")
            res = ctx.complete("ricercatrice.percorso", agents.system_prompt("researcher"), user, srcs, PATH_SCHEMA,
                               max_tokens=900) or {}
            data = res.get("data") if isinstance(res.get("data"), dict) else {}
            steps = []
            for st in (data.get("steps") or [])[:5]:
                cites = sorted({int(c) for c in st.get("citations") or [] if str(c).isdigit() and 1 <= int(c) <= len(srcs)})
                steps.append({"title": str(st.get("title") or "")[:160], "why": str(st.get("why") or "")[:400],
                              "documents": list({srcs[c - 1]["doc_id"]: ref(by_id[srcs[c - 1]["doc_id"]]) for c in cites}.values())})
            steps = [s_ for s_ in steps if s_["title"]]
            if steps and any(s_["documents"] for s_ in steps):
                path = {"topic": topic, "steps": steps, "questions": [str(q)[:200] for q in (data.get("questions") or [])[:3]],
                        "missing": str(data.get("missing") or "")[:400], "generated_by": res.get("model")}
                docs_ref = list({d["id"]: d for s_ in steps for d in s_["documents"]}.values())
                notices.append(post(ctx, "quest", "study_path", f"Percorso di studio: {topic}",
                                    "Percorso proposto a partire dai documenti che già possiedi.",
                                    {"documents": docs_ref, "path": path, "hypotheses": [path["missing"]] if path["missing"] else [],
                                     "next_step": steps[0]["title"]}, f"quest:path:{topic.lower()}", 0.55))
                sections.append({"key": "path", "title": f"Percorso di studio: {topic}", "items": steps})
    summary = (f"{len(gaps)} concetti citati senza documento, {len(questions)} domande aperte, "
               f"{len(unverified)} documenti da verificare" + (f"; percorso di studio su «{topic}»." if path else "."))
    return result(summary, sections, [d["id"] for s_ in sections for it in s_["items"] for d in it.get("documents", [])],
                  0.85, ctx, notices, path=path)


# -- Approfondire una proposta (any inhabitant) --------------------------------------------------------------
def deepen(ctx: Context) -> dict:
    nid = (ctx.job.get("params") or {}).get("notice")
    n = ctx.store.notice(nid) if nid else None
    if not n:
        raise Skip("La proposta non esiste più.")
    docs = [d for d in (n["data"].get("documents") or [])]
    by_id = {d["id"]: d for d in all_docs(ctx, include_private=True)}
    docs = [d for d in docs if d["id"] in by_id]
    if not docs:
        raise Skip("I documenti della proposta non sono più disponibili.")
    nodes, adj = graph_sets(ctx)
    near = []
    for d in docs:
        for nb in sorted(adj.get(d["id"], set()))[:5]:
            if nb in by_id:
                near.append({"from": d["title"], **ref(by_id[nb])})
    out: dict[str, Any] = {"neighbours": near[:10], "text": None, "sources": []}
    ok, why = ctx.can_use_model()
    ctx.model_reason = None if ok else why
    if ok:
        ctx.progress("Rileggo i documenti della proposta…")
        srcs = sources_of(ctx, [d["id"] for d in docs], 3)[:9]
        if srcs:
            user = (format_sources(srcs) + f"\n\nProposta: {n['title']}\n{n['body']}\n\nCompito: spiega in modo prudente "
                    "se e perché la proposta ha senso, distinguendo «Cosa è noto» (con [n]) e «Ipotesi», e indica un "
                    "prossimo passo. Se le fonti non la sostengono, dillo.")
            res = ctx.complete("approfondimento", agents.system_prompt(n.get("agent") or "callimaco"), user, srcs,
                               max_tokens=700)
            if res:
                text, used, _ = verify_citations(res["text"].strip(), len(srcs))
                out.update(text=text, cited=used, sources=[{"n": i, "doc_id": s["doc_id"], "title": s["title"],
                                                             "heading": s.get("heading")} for i, s in enumerate(srcs, 1)],
                           generated_by=res["model"])
    data = {**n["data"], "deepened": {**out, "at": datetime.now().isoformat(timespec="seconds"), "job": ctx.job["id"],
                                      "model_note": ctx.model_reason}}
    ctx.store.update_notice(n["id"], data=data)
    summary = ("Approfondimento scritto a partire dai documenti della proposta." if out["text"]
               else f"Raccolti {len(near)} documenti vicini a quelli della proposta.")
    return result(summary, [], [d["id"] for d in docs], 0.6 if out["text"] else 0.9, ctx, None, notice=n["id"])
