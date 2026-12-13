"""The Knowledge Garden: every area of knowledge (a category inside a building) is a plant.

The stage is decided by explicit criteria, all computed from the index and shown to the
owner; the number of documents alone never decides it.

  SEED      one document, or very little text (< 150 words in total)
  SPROUT    a few documents (2–3) or no explicit link yet
  PLANT     at least 3 documents and at least one explicit link
  TREE      at least 8 documents, half of them linked, at least 2 confirmed or extracted
  BRANCHES  a TREE that is also linked to at least 3 other areas
  DORMANT   nothing written or updated for more than 90 days (the growth stage is kept)
  DRY       nothing updated for more than a year, or only outdated / abandoned material
"""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date
from typing import Any, Optional

STAGES = ["seed", "sprout", "plant", "tree", "branches", "dormant", "dry"]
STAGE_LABELS = {"seed": "Seme", "sprout": "Germoglio", "plant": "Pianta", "tree": "Albero", "branches": "Ramificazione",
                "dormant": "Dormiente", "dry": "Secca"}
CRITERIA = {
    "seed": "Un solo documento o meno di 150 parole in tutto.",
    "sprout": "Pochi documenti (2–3) oppure nessun collegamento esplicito.",
    "plant": "Almeno 3 documenti e almeno un collegamento esplicito.",
    "tree": "Almeno 8 documenti, metà dei quali collegati, e almeno 2 confermati o estratti da fonti.",
    "branches": "Un albero collegato ad almeno 3 altre aree.",
    "dormant": "Nessuna scrittura o modifica da più di 90 giorni.",
    "dry": "Nessuna modifica da oltre un anno, oppure solo materiale superato o abbandonato.",
}


def _age(v: Any, today: date) -> Optional[int]:
    try:
        return (today - date.fromisoformat(str(v)[:10])).days
    except ValueError:
        return None


def plants(rt: Any, include_private: bool = False, today: Optional[date] = None) -> list[dict]:
    today = today or date.today()
    rows = rt.index._rows(
        "SELECT id, title, type, category, status, confidence, created, updated, tags, word_count, tower, section "
        "FROM documents WHERE archived=0 AND COALESCE(type,'')!='system' AND section NOT IN ('00_SYSTEM', '14_AI_CONTEXT')")
    private = rt.castle.private_slugs()
    names = {s["slug"]: s["name"] for s in rt.castle.structures(include_archived=True)}
    if not include_private:
        rows = [r for r in rows if r.get("tower") not in private]
    g = rt.index.graph()
    adj: dict[str, set[str]] = defaultdict(set)
    for e in g["edges"]:
        adj[e["source"]].add(e["target"])
        adj[e["target"]].add(e["source"])
    area_of = {}
    groups: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        key = f"{r.get('tower') or 'castello'}/{(r.get('category') or 'senza-categoria').strip().lower()}"
        area_of[r["id"]] = key
        groups[key].append(r)
    out = []
    for key, docs in groups.items():
        tower, cat = key.split("/", 1)
        n = len(docs)
        words = sum(d.get("word_count") or 0 for d in docs)
        linked = [d for d in docs if adj.get(d["id"])]
        other_areas = {area_of[nb] for d in docs for nb in adj.get(d["id"], set()) if nb in area_of} - {key}
        solid = [d for d in docs if d.get("confidence") in ("confirmed", "extracted")]
        ages = [a for a in (_age(d.get("updated") or d.get("created"), today) for d in docs) if a is not None]
        last = min(ages) if ages else None
        outdated = [d for d in docs if d.get("confidence") == "outdated" or d.get("status") in ("abandoned", "superseded")]
        if n == 1 or words < 150:
            growth = "seed"
        elif n <= 3 or not linked:
            growth = "sprout"
        elif n >= 8 and len(linked) * 2 >= n and len(solid) >= 2:
            growth = "branches" if len(other_areas) >= 3 else "tree"
        else:
            growth = "plant"
        stage = growth
        if last is not None and last > 365 or (outdated and len(outdated) * 2 >= n):
            stage = "dry"
        elif last is not None and last > 90:
            stage = "dormant"
        met = [CRITERIA[growth]] + ([CRITERIA[stage]] if stage != growth else [])
        tags = Counter(t for d in docs for t in d.get("tags") or [])
        by_month = Counter(str(d.get("created") or "")[:7] for d in docs if d.get("created"))
        out.append({
            "id": key, "tower": tower, "tower_name": names.get(tower, tower), "category": cat,
            "name": (docs[0].get("category") or "Senza categoria"), "stage": stage, "growth": growth,
            "stage_label": STAGE_LABELS[stage], "growth_label": STAGE_LABELS[growth], "criteria": met,
            "private": tower in private,
            "metrics": {"documents": n, "words": words, "linked": len(linked), "other_areas": len(other_areas),
                        "confirmed": len(solid), "outdated": len(outdated), "days_since_update": last,
                        "projects": sum(1 for d in docs if d.get("type") == "project"),
                        "ideas": sum(1 for d in docs if d.get("type") == "idea")},
            "tags": [t for t, _ in tags.most_common(5)],
            "history": sorted(by_month.items())[-12:],
            "connected_to": sorted(other_areas)[:8],
        })
    out.sort(key=lambda p: (p["tower"], -p["metrics"]["documents"]))
    return out


def plant(rt: Any, pid: str, include_private: bool = False) -> dict:
    p = next((x for x in plants(rt, include_private) if x["id"] == pid), None)
    if not p:
        raise KeyError(pid)
    tower, cat = pid.split("/", 1)
    docs = rt.index._rows(
        "SELECT id, title, type, status, confidence, created, updated, word_count FROM documents WHERE archived=0 "
        "AND COALESCE(tower,'castello')=? AND lower(COALESCE(category,'senza-categoria'))=? ORDER BY updated DESC LIMIT 200",
        (tower, cat))
    ids = {d["id"] for d in docs}
    events = [a for a in rt.index.activity(400) if a.get("doc_id") in ids][:30]
    return {**p, "documents": docs, "events": events, "all_criteria": CRITERIA, "stage_labels": STAGE_LABELS}
