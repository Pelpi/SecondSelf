"""The Observatory: one aggregated view of the whole castle, computed from the index,
the castle registry, the inhabitants' log and the AI status. Read-only, no model calls."""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, timedelta
from typing import Any

from . import agents
from .garden import plants


def overview(rt: Any, orch: Any) -> dict:
    today = date.today()
    private = rt.castle.private_slugs()
    structs = rt.castle.summary(include_archived=False)
    docs = rt.index._rows("SELECT id, title, type, status, created, updated, tower, category FROM documents "
                          "WHERE archived=0 AND COALESCE(type,'')!='system' AND section NOT IN ('00_SYSTEM')")
    g = rt.index.graph()
    months = [(today.replace(day=1) - timedelta(days=31 * i)).strftime("%Y-%m") for i in range(11, -1, -1)]
    created = Counter(str(d.get("created") or "")[:7] for d in docs)
    updated = Counter(str(d.get("updated") or "")[:7] for d in docs)
    evolution = [{"month": m, "created": created.get(m, 0), "updated": updated.get(m, 0)} for m in months]
    garden = plants(rt, include_private=False)
    ranked = sorted(garden, key=lambda p: (p["metrics"]["documents"] + 2 * p["metrics"]["linked"]), reverse=True)
    projects = [d for d in docs if d.get("type") == "project" and d.get("status") in ("active", "planning")
                and d.get("tower") not in private]
    week_ago = (today - timedelta(days=7)).isoformat()
    jobs = orch.store.rows("SELECT agent, status, count(*) n FROM jobs WHERE created >= ? GROUP BY agent, status",
                           (week_ago,))
    activity: dict[str, dict] = defaultdict(lambda: defaultdict(int))
    for j in jobs:
        activity[j["agent"]][j["status"]] += j["n"]
    accepted = [c for c in rt.ai.store.candidates("relation", status="accepted")
                if str(c.get("updated") or "")[:10] >= week_ago]
    pending = rt.ai.store.candidates("relation")
    by_tower = Counter(d.get("tower") for d in docs)
    edges_by_tower: Counter = Counter()
    tower_of = {n["id"]: n.get("tower") for n in g["nodes"]}
    for e in g["edges"]:
        a, b = tower_of.get(e["source"]), tower_of.get(e["target"])
        if a and b and a != b and a not in private and b not in private:
            edges_by_tower[tuple(sorted((a, b)))] += 1
    ai = rt.ai.status()
    return {
        "structures": [{"slug": s["slug"], "name": s["name"], "kind": s.get("building_type"), "kind_label": s.get("type_label"), "private": s.get("private"),
                        "rooms": len(s.get("rooms") or []), "documents": by_tower.get(s["slug"], 0)}
                       for s in structs.get("structures", [])],
        "totals": {"documents": len(docs), "explicit_links": len(g["edges"]), "suggested_links": len(pending),
                   "towers": sum(1 for s in structs.get("structures", []) if s.get("building_type") == "tower"),
                   "buildings": sum(1 for s in structs.get("structures", []) if s.get("building_type") != "tower"),
                   "rooms": sum(len(s.get("rooms") or []) for s in structs.get("structures", []))},
        "most_developed": ranked[:5], "least_developed": [p for p in reversed(ranked) if p["metrics"]["documents"] >= 1][:5],
        "garden_stages": Counter(p["stage"] for p in garden),
        "active_projects": [{"id": p["id"], "title": p["title"], "updated": p.get("updated"), "status": p.get("status")}
                            for p in sorted(projects, key=lambda p: str(p.get("updated") or ""), reverse=True)[:8]],
        "evolution": evolution,
        "new_relations": len(accepted),
        "tower_links": [{"a": a, "b": b, "n": n} for (a, b), n in edges_by_tower.most_common(12)],
        "residents": [{"id": a, "name": agents.AGENTS[a]["name"], "title": agents.AGENTS[a]["title"],
                       "week": dict(activity.get(a, {}))} for a in agents.ORDER],
        "ai": {"chat": ai.get("chat"), "mode": ai.get("mode"), "embedder": ai.get("embedder"),
               "queue": orch.status()},
    }
