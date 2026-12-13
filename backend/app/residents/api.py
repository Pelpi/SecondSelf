"""HTTP API of the inhabitants: /api/residents, /api/council, /api/board, /api/chronicles,
/api/garden, /api/observatory. Local only (served on 127.0.0.1 with the rest of the app)."""
from __future__ import annotations

from datetime import date
from typing import Any, Callable, Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel

from ..ai.privacy import PrivacyError
from ..ai.service import NotConfigured
from . import agents
from .council import ACTIONS, act, archive_chronicle, chronicle_markdown, open_council
from .garden import CRITERIA, STAGE_LABELS, plant, plants
from .observatory import overview
from .queue import period_of

HONEST = ("Gli abitanti lavorano solo mentre SELF CASTLE è aperto su questo computer: "
          "i compiti programmati che cadono quando è chiuso vengono recuperati all'apertura successiva.")


class JobIn(BaseModel):
    agent: str
    kind: str
    params: dict[str, Any] = {}
    force: bool = False


class ActionIn(BaseModel):
    action: str
    project: Optional[str] = None


class ChronicleIn(BaseModel):
    period: str = "day"
    date: Optional[str] = None
    force: bool = False


class InteractiveIn(BaseModel):
    active: bool = True


def build_router(get_rt: Callable[[], Any]) -> APIRouter:
    r = APIRouter(prefix="/api")

    def res():
        return get_rt().residents

    def guard(fn, *a, **kw):
        try:
            return fn(*a, **kw)
        except KeyError:
            raise HTTPException(404, "Elemento non trovato.")
        except NotConfigured as e:
            raise HTTPException(409, str(e))
        except PrivacyError as e:
            raise HTTPException(403, str(e))
        except ValueError as e:
            raise HTTPException(400, str(e))

    def state_of(agent_id: str, jobs: list[dict]) -> dict:
        mine = [j for j in jobs if j["agent"] == agent_id]
        running = next((j for j in mine if j["status"] == "running"), None)
        queued = [j for j in mine if j["status"] == "queued"]
        last = next((j for j in mine if j["status"] in ("completed", "needs_review", "failed")), None)
        if running:
            st = {"state": "working", "label": running["description"],
                  "detail": (running.get("progress") or {}).get("text"), "job": running["id"]}
        elif queued:
            st = {"state": "queued", "label": f"{len(queued)} compiti in attesa", "detail": queued[-1]["description"],
                  "job": queued[-1]["id"]}
        else:
            st = {"state": "idle", "label": "Nessun compito in corso", "detail": None, "job": None}
        st["last"] = {"id": last["id"], "description": last["description"], "status": last["status"],
                      "finished": last.get("finished"),
                      "summary": (last.get("result") or {}).get("summary") or last.get("error")} if last else None
        return st

    # -- the inhabitants ----------------------------------------------------------------------
    @r.get("/residents")
    def residents():
        R = res()
        jobs = R.store.jobs(limit=300)
        return {"agents": [{**agents.public(a), "status": state_of(a, jobs),
                            "enabled": a == "callimaco" or R.settings.data["agents"].get(a, True)} for a in agents.ORDER],
                "queue": R.orch.status(), "settings": R.settings.public(), "note": HONEST,
                "unread": len(R.store.notices("notice", "new")), "task_labels": agents.TASK_LABELS}

    @r.get("/residents/jobs")
    def jobs(status: Optional[str] = None, agent: Optional[str] = None, limit: int = 100, parent: Optional[str] = None):
        return {"jobs": res().store.jobs(status, agent, min(limit, 500), parent)}

    @r.get("/residents/jobs/{jid}")
    def job(jid: str):
        j = res().store.job(jid)
        if not j:
            raise HTTPException(404, "Compito non trovato.")
        return {**j, "children": res().store.jobs(parent=jid, limit=20)}

    @r.post("/residents/jobs", status_code=201)
    def submit(body: JobIn):
        if body.kind == "council" or body.kind not in agents.AGENTS.get(body.agent, {}).get("tasks", []) + ["deepen"]:
            raise HTTPException(400, "Questo abitante non svolge questo compito.")
        params = {k: v for k, v in body.params.items() if k in ("doc_ids", "period", "date", "topic", "narrative")}
        return guard(res().orch.submit, body.agent, body.kind, params, priority=4, trigger="manual",
                     period=period_of("day"), dedupe=not body.force)

    @r.post("/residents/jobs/{jid}/cancel")
    def cancel(jid: str):
        return guard(res().orch.cancel, jid)

    @r.post("/residents/jobs/{jid}/retry")
    def retry(jid: str):
        return guard(res().orch.retry, jid)

    @r.post("/residents/interactive")
    def interactive(body: InteractiveIn):
        res().orch.set_interactive(body.active)
        return {"interactive": res().orch.interactive}

    @r.get("/residents/settings")
    def settings():
        return res().settings.public()

    @r.patch("/residents/settings")
    def settings_update(patch: dict[str, Any]):
        out = res().settings.update(patch)
        res().store.event("owner", "settings.update", None, ", ".join(sorted(patch))[:300])
        return out

    @r.get("/residents/log")
    def log(limit: int = 300, actor: Optional[str] = None):
        return {"events": res().store.events(min(limit, 2000), actor)}

    @r.get("/residents/{agent_id}")
    def resident(agent_id: str):
        if agent_id not in agents.AGENTS:
            raise HTTPException(404, "Abitante non trovato.")
        R = res()
        jobs = R.store.jobs(agent=agent_id, limit=40)
        return {**agents.public(agent_id), "status": state_of(agent_id, jobs), "jobs": jobs,
                "events": R.store.events(80, agent_id), "note": HONEST}

    # -- the Council -------------------------------------------------------------------------------
    @r.get("/council/today")
    def council_today():
        R = res()
        today = period_of("day")
        running = [j for j in R.store.jobs(agent="callimaco", limit=10)
                   if j["kind"] == "council" and j["status"] in ("queued", "running")]
        return {"report": R.store.report("council", today), "job": running[0] if running else None,
                "mode": R.settings.data.get("council")}

    @r.post("/council/open")
    def council_open():
        return open_council(res().orch)

    @r.post("/council/convene", status_code=201)
    def council_convene(force: bool = False):
        R = res()
        today = period_of("day")
        if R.store.report("council", today) and not force:
            raise HTTPException(409, "Il Consiglio di oggi è già stato preparato.")
        return R.orch.submit("callimaco", "council", {}, agents.TASK_LABELS["council"], 3, "manual",
                             period=today, dedupe=not force)

    @r.get("/council/reports")
    def council_reports():
        return {"reports": res().store.reports("council")}

    @r.get("/council/reports/{period}")
    def council_report(period: str):
        rep = res().store.report("council", period)
        if not rep:
            raise HTTPException(404, "Nessun Consiglio per questa data.")
        return rep

    # -- Notice Board / Quest Board ----------------------------------------------------------------------
    @r.get("/board")
    def board(board: str = "notice", status: Optional[str] = "open", limit: int = 200):
        if board not in ("notice", "quest"):
            raise HTTPException(400, "Bacheca sconosciuta.")
        return {"items": res().store.notices(board, None if status == "all" else status, min(limit, 1000)),
                "unread": len(res().store.notices("notice", "new")), "actions": ACTIONS}

    @r.get("/board/unread")
    def unread():
        return {"unread": len(res().store.notices("notice", "new")),
                "quests": len(res().store.notices("quest", "new"))}

    @r.get("/board/{nid}")
    def notice(nid: str):
        n = res().store.notice(nid)
        if not n:
            raise HTTPException(404, "Avviso non trovato.")
        return {**n, "job_detail": res().store.job(n["job"]) if n.get("job") else None}

    @r.post("/board/{nid}/action")
    def action(nid: str, body: ActionIn):
        return guard(act, get_rt(), res().orch, nid, body.action, body.project)

    @r.post("/board/read-all")
    def read_all():
        R = res()
        for n in R.store.notices("notice", "new"):
            R.store.update_notice(n["id"], status="seen")
        return {"unread": 0}

    # -- Chronicles ---------------------------------------------------------------------------------------
    @r.get("/chronicles")
    def chronicles():
        R = res()
        return {"reports": [x for x in R.store.reports(limit=200) if x["kind"].startswith("chronicle")]}

    @r.post("/chronicles", status_code=201)
    def chronicle_new(body: ChronicleIn):
        if body.period not in ("day", "week", "month"):
            raise HTTPException(400, "Periodo non valido.")
        d = date.fromisoformat(body.date) if body.date else date.today()
        params = {"period": body.period, "date": d.isoformat()}
        return guard(res().orch.submit, "chronicler", "chronicle", params,
                     {"day": "Cronaca del giorno", "week": "Cronaca della settimana", "month": "Cronaca del mese"}[body.period],
                     4, "manual", None, period_of(body.period, d), not body.force)

    @r.get("/chronicles/{rid}")
    def chronicle_get(rid: str):
        rep = res().store.one("SELECT * FROM reports WHERE id=?", (rid,))
        if not rep or not rep["kind"].startswith("chronicle"):
            raise HTTPException(404, "Cronaca non trovata.")
        return rep

    @r.get("/chronicles/{rid}/markdown", response_class=PlainTextResponse)
    def chronicle_md(rid: str):
        rep = chronicle_get(rid)
        return PlainTextResponse(chronicle_markdown(rep), media_type="text/markdown; charset=utf-8",
                                 headers={"Content-Disposition": f'attachment; filename="cronaca-{rep["period"]}.md"'})

    @r.post("/chronicles/{rid}/archive", status_code=201)
    def chronicle_archive(rid: str):
        return guard(archive_chronicle, get_rt(), res().store, rid)

    # -- Knowledge Garden & Observatory --------------------------------------------------------------------------
    @r.get("/garden")
    def garden():
        R = res()
        return {"plants": plants(get_rt(), R.settings.data.get("include_private_tower", False)),
                "criteria": CRITERIA, "stage_labels": STAGE_LABELS}

    @r.get("/garden/plant")
    def garden_plant(id: str):
        return guard(plant, get_rt(), id, res().settings.data.get("include_private_tower", False))

    @r.get("/observatory")
    def observatory():
        return overview(get_rt(), res().orch)

    return r
