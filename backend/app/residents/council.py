"""The Daily Council, the Discoveries, the boards' actions, the chronicles' export and the schedule.

The Council is a job of Callimaco: each enabled specialist runs its own task (recorded as a
child job), then Callimaco composes the session from their results. One report per day:
opening the page shows the stored report, it never regenerates it.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any, Optional

from ..ai.rag import format_sources, verify_citations
from ..ai.embeddings import cosine
from . import agents
from .queue import Context, Orchestrator, period_of, previous
from .tasks import age_days, all_docs, day, graph_sets, post, ref, result

COUNCIL_MESSAGE = "Il Consiglio ha preparato le nuove osservazioni della giornata."
SPECIALISTS = [("archivist", "archive_review"), ("cartographer", "map_connections"), ("inventor", "invent"),
               ("chronicler", "chronicle"), ("researcher", "research_gaps")]


# -- Discoveries ------------------------------------------------------------------------------------------
def discoveries(ctx: Context, limit: int) -> list[dict]:
    """At most `limit` new discoveries, each from verifiable data. Few and good: nothing is forced."""
    kinds = ctx.settings.get("kinds") or {}
    docs = all_docs(ctx)
    by_id = {d["id"]: d for d in docs}
    out: list[dict] = []
    today = date.today()

    if kinds.get("discovery", True):
        pend = [c for c in ctx.rt.ai.store.candidates("relation")
                if c["data"]["source"] in by_id and c["data"]["target"] in by_id]
        pend.sort(key=lambda c: (by_id[c["data"]["source"]].get("section") == by_id[c["data"]["target"]].get("section"),
                                 -(c["data"].get("confidence") or 0)))
        for c in pend:
            d = c["data"]
            a, b = by_id[d["source"]], by_id[d["target"]]
            cross = a.get("section") != b.get("section")
            n = post(ctx, "notice", "discovery", f"Possibile collegamento tra «{a['title']}» e «{b['title']}»",
                     d.get("explanation") or "I due documenti trattano temi vicini.",
                     {"candidate": c["id"], "documents": [ref(a), ref(b)],
                      "reason": "Due documenti non collegati hanno contenuti simili"
                                + (" pur stando in aree diverse del castello." if cross else "."),
                      "generated_by": d.get("method"), "relations": [{"source": a["id"], "target": b["id"],
                                                                     "rel": d.get("relation"), "suggested": True}],
                      "known": [d.get("explanation")] if d.get("explanation") else [],
                      "hypotheses": ["Il tipo di relazione è da confermare."],
                      "next_step": "Apri i due documenti e conferma o rifiuta il collegamento."},
                     "link:" + "|".join(sorted((a["id"], b["id"]))), d.get("confidence"))
            if n:
                out.append(n)
                break

    if kinds.get("rediscovery", True) and len(out) < limit:
        opened = {r["doc_id"]: r["at"] for r in ctx.rt.index._rows("SELECT doc_id, at FROM access")}
        recent = [d for d in docs if (age_days(d.get("updated"), today) or 999) <= 14]
        old = [d for d in docs if (age_days(d.get("updated"), today) or 0) >= 180
               and (datetime.now().timestamp() - opened.get(d["id"], 0)) > 60 * 86400]
        try:
            vecs = ctx.rt.ai.retriever.doc_vectors(ctx.rt.ai.embedder())
        except Exception:  # noqa: BLE001
            vecs = {}
        best = None
        for o in old:
            for r in recent:
                if o["id"] in vecs and r["id"] in vecs and o["id"] != r["id"]:
                    s = cosine(vecs[o["id"]], vecs[r["id"]])
                    shared = set(o.get("tags") or []) & set(r.get("tags") or [])
                    score = s + 0.1 * len(shared)
                    if (s >= 0.5 or shared) and (best is None or score > best[0]):
                        best = (score, o, r, s, sorted(shared))
        if best:
            _, o, r, s, shared = best
            n = post(ctx, "notice", "rediscovery", f"Da riscoprire: «{o['title']}»",
                     f"Non lo modifichi dal {day(o.get('updated'))}, ma è vicino a «{r['title']}», su cui hai lavorato di recente.",
                     {"documents": [ref(o), ref(r)], "reason": "Documento dimenticato simile a un lavoro recente.",
                      "known": [f"Ultimo aggiornamento: {day(o.get('updated'))}.",
                                (f"Tag in comune: {', '.join('#' + t for t in shared)}." if shared else
                                 f"Somiglianza del contenuto: {s:.2f}.")],
                      "next_step": f"Rileggi «{o['title']}» accanto a «{r['title']}»."},
                     f"rediscovery:{o['id']}", round(min(0.9, 0.4 + s / 2), 2))
            if n:
                out.append(n)

    if kinds.get("opportunity", True) and len(out) < limit:
        nodes, adj = graph_sets(ctx)
        ideas = [d for d in docs if d.get("type") == "idea"]
        projects = [d for d in docs if d.get("type") == "project" and d.get("status") in ("active", "planning")]
        cands = []
        for i in ideas:
            for p in projects:
                shared = sorted(set(i.get("tags") or []) & set(p.get("tags") or []))
                if shared and p["id"] not in adj.get(i["id"], set()):
                    cands.append((len(shared), i, p, shared))
        cands.sort(key=lambda x: -x[0])
        for _, i, p, shared in cands:
            n = post(ctx, "notice", "opportunity", f"Potenziale opportunità: «{i['title']}» per «{p['title']}»",
                     f"L'idea e il progetto condividono {', '.join('#' + t for t in shared)} ma non sono collegati.",
                     {"documents": [ref(i), ref(p)], "idea": i["id"], "project": p["id"],
                      "reason": "Un'idea non collegata tocca gli stessi temi di un progetto in corso.",
                      "known": [f"Tag in comune: {', '.join('#' + t for t in shared)}.",
                                f"Stato del progetto: {p.get('status')}."],
                      "hypotheses": ["L'idea potrebbe essere utile al progetto: da valutare."],
                      "next_step": "Accetta per collegare l'idea al progetto, oppure approfondisci."},
                     f"opportunity:{i['id']}|{p['id']}", round(min(0.85, 0.5 + 0.1 * len(shared)), 2))
            if n:
                out.append(n)
                break
    return out[:limit]


# -- Quests -----------------------------------------------------------------------------------------------
def quests(ctx: Context) -> list[dict]:
    cap = int(ctx.settings.get("max_quests", 5))
    room = cap - len(ctx.store.notices("quest", "open"))
    if room <= 0:
        return []
    docs = all_docs(ctx)
    by_id = {d["id"]: d for d in docs}
    f = ctx.rt.maintenance.findings()["findings"]
    out: list[dict] = []
    for it in f["outdated_projects"]:
        if it["id"] in by_id and len(out) < room:
            d = by_id[it["id"]]
            n = post(ctx, "quest", "project", f"Riprendere o chiudere «{d['title']}»", it["why"] + ".",
                     {"documents": [ref(d)], "known": [it["why"]],
                      "next_step": "Aggiorna lo stato del progetto (attivo, in pausa, completato) o scrivi il prossimo passo."},
                     f"quest:project:{d['id']}:{day(d.get('updated'))}", 0.95)
            if n:
                out.append(n)
    inbox = [i for i in f["inbox"] if i["id"] in by_id]
    if len(inbox) >= 3 and len(out) < room:
        n = post(ctx, "quest", "inbox", f"Elaborare {len(inbox)} elementi dell'Inbox",
                 "Elementi importati che aspettano una destinazione.",
                 {"documents": [ref(by_id[i["id"]]) for i in inbox[:6]], "known": [f"{len(inbox)} elementi in attesa."],
                  "next_step": "Apri l'Inbox e accetta, sposta o archivia gli elementi."},
                 f"quest:inbox:{period_of('week')}", 0.95)
        if n:
            out.append(n)
    for it in f["incomplete"]:
        if it["id"] in by_id and len(out) < room:
            d = by_id[it["id"]]
            n = post(ctx, "quest", "complete", f"Completare «{d['title']}»", it["why"] + ".",
                     {"documents": [ref(d)], "known": [it["why"]], "next_step": "Apri il documento e completalo."},
                     f"quest:complete:{d['id']}", 0.9)
            if n:
                out.append(n)
                break
    return out


# -- The Council ------------------------------------------------------------------------------------------
def council(ctx: Context) -> dict:
    orch: Orchestrator = ctx.orch
    period = ctx.job.get("period") or period_of("day")
    enabled = ctx.settings.get("agents") or {}
    contributions = []
    for agent, kind in SPECIALISTS:
        if not enabled.get(agent, True):
            continue
        ctx.progress(f"{agents.AGENTS[agent]['name']} presenta il suo lavoro…")
        params: dict[str, Any] = {"council": True}
        if kind == "chronicle":
            params.update(period="day", date=previous("day", date.fromisoformat(period)).isoformat())
        child = orch.run_child(ctx, agent, kind, params)
        res = child.get("result") or {}
        contributions.append({
            "agent": agent, "name": agents.AGENTS[agent]["name"], "title": agents.AGENTS[agent]["title"],
            "job": child["id"], "status": child["status"], "summary": res.get("summary") or child.get("error") or "",
            "highlights": [{"section": s["title"], "items": s["items"][:3]} for s in (res.get("sections") or [])[:3]],
            "model": child.get("model"), "model_note": res.get("model_note"),
            "notices": res.get("notices") or [], "report": res.get("report")})
    ctx.check()
    ctx.progress("Callimaco raccoglie le scoperte della giornata…")
    found = discoveries(ctx, int(ctx.settings.get("max_discoveries", 3)))
    new_quests = quests(ctx)

    intro, cited = None, []
    ok, why = ctx.can_use_model()
    ctx.model_reason = None if ok else why
    useful = [c for c in contributions if c["status"] in ("completed", "needs_review") and c["summary"]]
    if ok and useful:
        srcs = [{"doc_id": f"contributo-{c['agent']}", "title": f"{c['name']}, {c['title']}", "text": c["summary"]}
                for c in useful] + [{"doc_id": f"scoperta-{n['id']}", "title": n["title"], "text": n["body"]} for n in found]
        user = (format_sources(srcs) + "\n\nCompito: come Callimaco, apri il Consiglio di oggi con 2-4 frasi che "
                "riassumono le osservazioni più utili, citando [n]. Nessuna informazione che non sia nelle fonti.")
        res = ctx.complete("consiglio.sintesi", agents.system_prompt("callimaco"), user, [], max_tokens=400)
        if res:
            intro, cited, _ = verify_citations(res["text"].strip(), len(srcs))
    data = {"message": COUNCIL_MESSAGE, "period": period, "intro": intro, "intro_cited": cited,
            "contributions": contributions, "discoveries": [n["id"] for n in found],
            "quests": [n["id"] for n in new_quests], "model": ctx.model_used, "model_note": ctx.model_reason,
            "trigger": ctx.job.get("trigger")}
    d = date.fromisoformat(period)
    rep = ctx.store.save_report("council", period, f"Consiglio del {d.day}/{d.month}/{d.year}", data, ctx.job["id"])
    notices = [post(ctx, "notice", "council", COUNCIL_MESSAGE,
                    f"{len(contributions)} abitanti hanno lavorato: {len(found)} scoperte, {len(new_quests)} attività suggerite.",
                    {"report": rep["id"]}, f"council:{period}")]
    summary = (f"Consiglio del {period}: {len(useful)} contributi, {len(found)} scoperte, "
               f"{len(new_quests)} attività suggerite.")
    return result(summary, [], [], 0.9, ctx, notices + found + new_quests, report=rep["id"])


# -- Board actions (the owner decides) ---------------------------------------------------------------------
ACTIONS = ("seen", "accept", "reject", "archive", "deepen", "to_quest", "link_project", "done", "reopen")


def act(rt: Any, orch: Orchestrator, nid: str, action: str, project: Optional[str] = None) -> dict:
    store = orch.store
    n = store.notice(nid)
    if not n:
        raise KeyError(nid)
    if action not in ACTIONS:
        raise ValueError(f"Azione sconosciuta: {action}")
    data = n["data"]
    outcome: dict[str, Any] = {}
    if action == "seen":
        if n["status"] == "new":
            store.update_notice(nid, status="seen")
    elif action == "accept":
        if data.get("candidate"):
            c = rt.ai.store.candidate(data["candidate"])
            if c and c["status"] == "pending":
                outcome["document"] = rt.relations.accept(data["candidate"])["id"]
        elif data.get("organize_candidate"):
            c = rt.ai.store.candidate(data["organize_candidate"])
            if c and c["status"] == "pending":
                outcome["document"] = rt.ops.accept_organize(data["organize_candidate"])["id"]
        elif n["kind"] == "opportunity" and data.get("idea") and data.get("project"):
            outcome["document"] = rt.knowledge.add_relation(data["idea"], data["project"], "related")["id"]
        store.update_notice(nid, status="accepted")
    elif action == "reject":
        if data.get("candidate"):
            c = rt.ai.store.candidate(data["candidate"])
            if c and c["status"] == "pending":
                rt.relations.reject(data["candidate"])
        elif data.get("organize_candidate"):
            c = rt.ai.store.candidate(data["organize_candidate"])
            if c and c["status"] == "pending":
                rt.ops.reject(data["organize_candidate"])
        store.update_notice(nid, status="rejected")
    elif action == "archive":
        store.update_notice(nid, status="archived")
    elif action == "done":
        store.update_notice(nid, status="done")
    elif action == "reopen":
        store.update_notice(nid, status="seen")
    elif action == "deepen":
        agent = n.get("agent") if n.get("agent") in agents.AGENTS else "callimaco"
        job = orch.submit(agent, "deepen", {"notice": nid}, f"Approfondire: {n['title'][:80]}", priority=2,
                          trigger="manual", dedupe=False)
        outcome["job"] = job["id"]
        if n["status"] == "new":
            store.update_notice(nid, status="seen")
    elif action == "to_quest":
        q = store.add_notice("quest", "from_notice", n["title"], n["body"], {**data, "from_notice": nid},
                             n.get("agent"), n.get("job"), n.get("confidence"), n.get("period"), f"quest:notice:{nid}")
        outcome["quest"] = q["id"] if q else None
        store.update_notice(nid, status="converted")
    elif action == "link_project":
        if not project:
            raise ValueError("Scegli il progetto da collegare.")
        docs = [d["id"] for d in data.get("documents") or [] if d["id"] != project]
        if not docs:
            raise ValueError("La proposta non ha documenti da collegare.")
        outcome["document"] = rt.knowledge.add_relation(docs[0], project, "related")["id"]
        store.update_notice(nid, project=project, status="accepted")
    store.event("owner", f"board.{action}", nid, n["title"])
    return {"notice": store.notice(nid), **outcome}


# -- Chronicles export -------------------------------------------------------------------------------------
def chronicle_markdown(rep: dict) -> str:
    d = rep["data"]
    lines = [f"# {rep['title']}", "", f"_Periodo: {d['start']} → {d['end']} · scritto dal Cronista dai soli eventi "
                                     "registrati nell'archivio._", ""]
    if d.get("narrative"):
        lines += ["## Racconto", "", "> Testo generato dal modello locale a partire dai fatti elencati sotto.", "",
                  d["narrative"], ""]
    lines += ["## Fatti registrati", ""]
    if not d.get("facts"):
        lines.append("Nessun evento registrato nel periodo.")
    for f in d.get("facts", []):
        docs = ", ".join(f"[[{x['id']}|{x['title']}]]" for x in f["documents"])
        lines.append(f"{f['n']}. {f['text']}" + (f" — {docs}" if docs else ""))
    return "\n".join(lines) + "\n"


def archive_chronicle(rt: Any, store: Any, rid: str) -> dict:
    rep = store.one("SELECT * FROM reports WHERE id=?", (rid,))
    if not rep or not rep["kind"].startswith("chronicle"):
        raise KeyError(rid)
    if rep.get("archived_doc"):
        raise ValueError("Questa cronaca è già stata archiviata nella biblioteca.")
    d = rep["data"]
    srcs, seen = [], set()
    for f in d.get("facts", []):
        for x in f["documents"]:
            if x["id"] not in seen:
                seen.add(x["id"])
                srcs.append({"n": len(srcs) + 1, "doc_id": x["id"], "title": x["title"]})
    body = chronicle_markdown(rep).split("\n", 2)[2]
    doc = rt.ops.save_result(rep["title"], body, srcs, "cronaca")
    store.execute("UPDATE reports SET archived_doc=? WHERE id=?", (doc["id"], rid))
    store.event("owner", "chronicle.archive", rid, rep["title"])
    return doc


# -- Local schedule -----------------------------------------------------------------------------------------
def make_scheduler(rt: Any, orch: Orchestrator):
    """Checked every minute while SELF CASTLE is open (and at start-up, so missed runs are recovered
    at the next opening: nothing runs while the computer or the app is off)."""
    def tick(now: Optional[datetime] = None) -> list[dict]:
        now = now or datetime.now()
        s = orch.settings.data
        state = s.setdefault("schedule_state", {})
        today = now.date()
        queued: list[dict] = []
        missed = lambda key, value: state.get(key) not in (None, value)  # noqa: E731

        mode = s.get("council", "on_open")
        hour = {"morning": 7, "evening": 19}.get(mode)
        if hour is not None and now.hour >= hour and state.get("council") != today.isoformat() \
                and not orch.store.report("council", today.isoformat()):
            queued.append(orch.submit("callimaco", "council", {}, agents.TASK_LABELS["council"], 3,
                                      "schedule" if state.get("council") in (None, (today - timedelta(days=1)).isoformat())
                                      else "recovered", period=today.isoformat()))
            state["council"] = today.isoformat()
        for kind, flag in (("week", "weekly_chronicle"), ("month", "monthly_chronicle")):
            if not s.get(flag):
                continue
            last = previous(kind, today)
            per = period_of(kind, last)
            if state.get(f"chronicle_{kind}") != per and not orch.store.report(f"chronicle_{kind}", per):
                queued.append(orch.submit("chronicler", "chronicle", {"period": kind, "date": last.isoformat()},
                                          f"Cronaca {'della settimana' if kind == 'week' else 'del mese'}", 6,
                                          "recovered" if missed(f"chronicle_{kind}", per) else "schedule", period=per))
                state[f"chronicle_{kind}"] = per
        if s.get("on_import"):
            known = orch.store.analyzed("archivist")
            rows = rt.index._rows("SELECT id, hash FROM documents WHERE archived=0 AND COALESCE(type,'')!='system' "
                                  "AND section NOT IN ('00_SYSTEM')")
            fresh = sorted(r["id"] for r in rows if known.get(r["id"]) != r["hash"])
            if fresh and known and not orch.store.jobs(status="queued", agent="archivist", limit=1):
                queued.append(orch.submit("archivist", "archive_review", {"doc_ids": fresh[:200]},
                                          f"Nuovi contenuti: {len(fresh)} documenti", 7, "import"))
            elif fresh and not known:
                # first run: remember the current archive without analysing it all at once
                orch.store.mark_analyzed("archivist", [(r["id"], r["hash"] or "") for r in rows])
        orch.settings.save()
        return [q for q in queued if not q.get("deduplicated")]

    return tick


def open_council(orch: Orchestrator) -> dict:
    """'on_open': the first opening of the day convenes the Council (once)."""
    today = period_of("day")
    rep = orch.store.report("council", today)
    if rep:
        return {"report": rep, "job": None}
    if orch.settings.data.get("council") != "on_open":
        return {"report": None, "job": None}
    job = orch.submit("callimaco", "council", {}, agents.TASK_LABELS["council"], 3, "open", period=today)
    return {"report": None, "job": job}
