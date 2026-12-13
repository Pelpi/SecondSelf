"""THE LIVING CASTLE — the inhabitants: queue, tasks, Council, Discoveries, boards, chronicles,
garden, observatory and talking to a resident. Fictional data, scripted providers: no request
leaves the machine."""
from datetime import date, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from app.ai import providers
from app.config import Settings
from app.main import Runtime, create_app
from app.residents.queue import Orchestrator

from .fake_providers import FakeAPI
from .test_ai import SAMPLE, add_provider, sse


@pytest.fixture
def fake(monkeypatch):
    api = FakeAPI()
    monkeypatch.setattr(providers, "TRANSPORT", httpx.MockTransport(api))
    return api


@pytest.fixture
def env(tmp_path, fake, monkeypatch):
    monkeypatch.setenv("SECOND_SELF_NO_KEYRING", "1")
    rt = Runtime(Settings(state_dir=tmp_path / "state", vault_dir=tmp_path / "vault", device_name="pc-test"))
    rt.index.scan()
    c = TestClient(create_app(rt))
    ids = {}
    for title, type_, section, tags, body in SAMPLE + [
        ("Orto sul balcone", "project", "04_PROJECTS", ["giardinaggio"],
         "## Obiettivo\n\nColtivare pomodori e basilico sul balcone di casa usando vasi riciclati.\n\n"
         "Come si gestisce l'irrigazione quando sono via per una settimana?"),
        ("Compostiera da balcone", "idea", "03_KNOWLEDGE", ["giardinaggio"],
         "Idea: una piccola compostiera chiusa da balcone, in legno, accanto ai vasi dell'orto.")]:
        body_json = {"title": title, "type": type_, "section": section, "tags": tags, "body": body}
        if type_ == "project":
            body_json["status"] = "active"
        d = c.post("/api/documents", json=body_json).json()
        ids[title] = d["id"]
    rt.ai.sync()
    return c, rt, ids, fake


def run(rt):
    return rt.residents.orch.run_pending()


def test_council_without_model_is_deterministic_and_stored_once(env):
    c, rt, ids, fake = env
    r = c.get("/api/residents").json()
    assert [a["id"] for a in r["agents"]] == ["callimaco", "archivist", "cartographer", "inventor", "chronicler", "researcher"]
    assert all(a["status"]["state"] == "idle" for a in r["agents"])
    assert "solo mentre SELF CASTLE è aperto" in r["note"]

    job = c.post("/api/council/convene").json()
    assert job["status"] == "queued"
    assert run(rt) == 1
    today = c.get("/api/council/today").json()
    rep = today["report"]
    assert rep and rep["data"]["message"] == "Il Consiglio ha preparato le nuove osservazioni della giornata."
    agents_ = [x["agent"] for x in rep["data"]["contributions"]]
    assert agents_ == ["archivist", "cartographer", "inventor", "chronicler", "researcher"]
    assert all(x["status"] in ("completed", "needs_review") for x in rep["data"]["contributions"])
    assert "Nessun modello" in (rep["data"]["model_note"] or "")
    assert rep["data"]["intro"] is None            # no model: no invented summary
    # each specialist contribution is a real, traceable child job
    children = c.get(f"/api/residents/jobs/{job['id']}").json()["children"]
    assert len(children) == 5 and all(ch["parent"] == job["id"] for ch in children)
    # opening again shows the same report: never regenerated on view
    assert c.post("/api/council/open").json()["report"]["id"] == rep["id"]
    assert c.post("/api/council/convene").status_code == 409
    assert not fake.requests                        # nothing left the machine


def test_discoveries_are_grounded_unique_and_actionable(env):
    c, rt, ids, _ = env
    c.post("/api/council/convene")
    run(rt)
    items = c.get("/api/board?board=notice").json()["items"]
    kinds = {n["kind"] for n in items}
    assert "council" in kinds
    opp = [n for n in items if n["kind"] == "opportunity"]
    assert opp, kinds
    n = opp[0]
    assert {d["id"] for d in n["data"]["documents"]} == {ids["Compostiera da balcone"], ids["Orto sul balcone"]}
    assert n["data"]["reason"] and n["data"]["next_step"] and n["data"]["known"]
    assert "Potenziale" in n["title"]               # prudent wording
    assert len([x for x in items if x["kind"] in ("discovery", "rediscovery", "opportunity")]) <= 3
    # accepting links the idea to the project (the owner's decision), and is logged
    out = c.post(f"/api/board/{n['id']}/action", json={"action": "accept"}).json()
    assert out["notice"]["status"] == "accepted"
    doc = c.get(f"/api/documents/{ids['Compostiera da balcone']}").json()
    assert ids["Orto sul balcone"] in str(doc["frontmatter"].get("related"))
    log = c.get("/api/residents/log").json()["events"]
    assert any(e["action"] == "board.accept" and e["actor"] == "owner" for e in log)
    # a new Council another day never proposes the same thing again
    rt.residents.store.execute("DELETE FROM reports")
    c.post("/api/council/convene?force=true")
    run(rt)
    again = c.get("/api/board?board=notice&status=all").json()["items"]
    assert len([x for x in again if x["kind"] == "opportunity"]) == 1


def test_private_tower_never_reaches_discoveries_or_garden(env):
    c, rt, ids, _ = env
    private = rt.castle.private_slugs()
    priv_doc = c.get(f"/api/documents/{ids['Diario privato']}").json()
    assert priv_doc.get("tower") in private
    c.post("/api/council/convene")
    run(rt)
    for board in ("notice", "quest"):
        for n in c.get(f"/api/board?board={board}&status=all").json()["items"]:
            assert ids["Diario privato"] not in str(n["data"])
    assert not any(p["tower"] in private for p in c.get("/api/garden").json()["plants"])


def test_queue_persistence_dedupe_cancel_retry(env, tmp_path):
    c, rt, ids, _ = env
    orch = rt.residents.orch
    a = c.post("/api/residents/jobs", json={"agent": "archivist", "kind": "archive_review"}).json()
    b = c.post("/api/residents/jobs", json={"agent": "archivist", "kind": "archive_review"}).json()
    assert b["id"] == a["id"] and b.get("deduplicated")
    assert c.post("/api/residents/jobs", json={"agent": "archivist", "kind": "invent"}).status_code == 400
    # cancel a queued job
    assert c.post(f"/api/residents/jobs/{a['id']}/cancel").json()["status"] == "cancelled"
    assert c.post(f"/api/residents/jobs/{a['id']}/cancel").status_code == 400
    # retry it, then simulate an interruption while running: a new orchestrator resumes it
    assert c.post(f"/api/residents/jobs/{a['id']}/retry").json()["status"] == "queued"
    rt.residents.store.update_job(a["id"], status="running")
    Orchestrator(rt, rt.residents.store, rt.residents.settings, orch.tasks)
    j = rt.residents.store.job(a["id"])
    assert j["status"] == "queued" and "interruzione" in j["progress"]["text"]
    run(rt)
    j = c.get(f"/api/residents/jobs/{a['id']}").json()
    assert j["status"] in ("completed", "needs_review")
    assert "documenti" in j["result"]["summary"] and "counts" in j["result"]
    # a failing task is retried, then marked failed with its error
    def boom(ctx):
        raise TimeoutError("lento")
    orch.tasks["research_gaps"] = boom
    f = orch.submit("researcher", "research_gaps", {"x": 1})
    run(rt)
    f = rt.residents.store.job(f["id"])
    assert f["status"] == "failed" and f["attempts"] == 3 and "lento" in f["error"]


def test_inventor_with_local_model_drops_ungrounded_proposals(env):
    c, rt, ids, fake = env
    add_provider(c, "ollama", key=None)
    job = c.post("/api/residents/jobs", json={"agent": "inventor", "kind": "invent"}).json()
    run(rt)
    j = c.get(f"/api/residents/jobs/{job['id']}").json()
    assert j["status"] == "needs_review", j
    assert j["model"] and "ollama" in j["model"].lower()
    props = [n for n in c.get("/api/board?board=notice").json()["items"] if n["kind"] == "proposal"]
    assert [n["title"] for n in props] == ["Proposta: Orto modulare con compost integrato"]
    assert props[0]["data"]["documents"] and props[0]["data"]["hypotheses"]
    assert all(r.url.host in ("localhost", "127.0.0.1") for r in fake.requests)
    audit = c.get("/api/ai/audit").json()
    entries = audit.get("entries", audit) if isinstance(audit, dict) else audit
    assert any("abitanti.inventore" in e["operation"] for e in entries)


def test_background_work_never_uses_an_external_provider(env):
    c, rt, ids, fake = env
    add_provider(c)                                   # anthropic (external)
    n_before = len(fake.requests)
    j = rt.residents.orch.submit("researcher", "research_gaps", {}, trigger="schedule")
    run(rt)
    j = rt.residents.store.job(j["id"])
    assert j["status"] in ("completed", "needs_review"), j["error"]
    assert "non è locale" in j["result"]["model_note"]
    assert len(fake.requests) == n_before


def test_chronicle_facts_only_export_and_archive(env):
    c, rt, ids, _ = env
    today = date.today().isoformat()
    job = c.post("/api/chronicles", json={"period": "day", "date": today}).json()
    run(rt)
    reps = c.get("/api/chronicles").json()["reports"]
    assert reps and reps[0]["kind"] == "chronicle_day"
    rep = c.get(f"/api/chronicles/{reps[0]['id']}").json()
    assert rep["data"]["facts"] and rep["data"]["narrative"] is None
    assert any("Lampada parametrica" in f["text"] for f in rep["data"]["facts"])
    md = c.get(f"/api/chronicles/{rep['id']}/markdown")
    assert md.status_code == 200 and md.text.startswith("# Cronaca") and "Fatti registrati" in md.text
    doc = c.post(f"/api/chronicles/{rep['id']}/archive").json()
    assert doc["confidence"] == "inferred" and "Cronaca" in doc["title"]
    assert c.post(f"/api/chronicles/{rep['id']}/archive").status_code == 400
    # an empty period is reported as empty, never filled with invented events
    c.post("/api/chronicles", json={"period": "day", "date": "2001-01-01"})
    run(rt)
    empty = [r for r in c.get("/api/chronicles").json()["reports"] if r["period"] == "2001-01-01"][0]
    assert c.get(f"/api/chronicles/{empty['id']}").json()["data"]["empty"] is True
    assert job["agent"] == "chronicler"


def test_garden_stages_have_explicit_criteria(env):
    c, rt, ids, _ = env
    g = c.get("/api/garden").json()
    assert set(g["criteria"]) == {"seed", "sprout", "plant", "tree", "branches", "dormant", "dry"}
    assert g["plants"]
    for p in g["plants"]:
        assert p["stage"] in g["criteria"] and p["criteria"] and "documents" in p["metrics"]
    detail = c.get("/api/garden/plant", params={"id": g["plants"][0]["id"]}).json()
    assert detail["documents"] and "all_criteria" in detail
    assert c.get("/api/garden/plant", params={"id": "nessuna/area"}).status_code == 404


def test_observatory_overview(env):
    c, rt, ids, _ = env
    o = c.get("/api/observatory").json()
    assert o["totals"]["documents"] >= len(SAMPLE)
    assert len(o["evolution"]) == 12 and o["residents"][0]["id"] == "callimaco"
    assert o["active_projects"] and o["ai"]["queue"]["worker"] is False


def test_talking_to_a_resident_and_delegation(env):
    c, rt, ids, _ = env
    add_provider(c, "ollama", key=None)
    ev = sse(c.post("/api/ai/ask", json={"question": "ci sono documenti duplicati?", "agent": "archivist"}))
    meta = ev[0]
    assert meta["agent"]["name"] == "Ilaria" and meta["delegated_by"] is None
    done = [e for e in ev if e["type"] == "done"][0]["message"]
    assert done["agent"]["id"] == "archivist"
    ev = sse(c.post("/api/ai/ask", json={"question": "che collegamenti ci sono tra i progetti?", "agent": "auto"}))
    assert ev[0]["agent"]["id"] == "cartographer" and ev[0]["delegated_by"] == "callimaco"
    # plain questions keep Callimaco exactly as before
    ev = sse(c.post("/api/ai/ask", json={"question": "a che punto è la lampada?"}))
    assert ev[0]["agent"] is None


def test_board_actions_quest_and_deepen(env):
    c, rt, ids, _ = env
    c.post("/api/residents/jobs", json={"agent": "researcher", "kind": "research_gaps"})
    c.post("/api/council/convene")
    run(rt)
    notice = c.get("/api/board?board=notice").json()["items"][0]
    out = c.post(f"/api/board/{notice['id']}/action", json={"action": "to_quest"}).json()
    assert out["notice"]["status"] == "converted" and out["quest"]
    assert any(q["id"] == out["quest"] for q in c.get("/api/board?board=quest").json()["items"])
    disc = [n for n in c.get("/api/board?board=notice").json()["items"] if n["data"].get("documents")][0]
    d = c.post(f"/api/board/{disc['id']}/action", json={"action": "deepen"}).json()
    run(rt)
    n = c.get(f"/api/board/{disc['id']}").json()
    assert n["data"]["deepened"]["job"] == d["job"]
    assert c.post(f"/api/board/{disc['id']}/action", json={"action": "boh"}).status_code == 400
    assert c.post(f"/api/board/{disc['id']}/action", json={"action": "link_project"}).status_code == 400


def test_schedule_recovers_missed_runs_and_watches_imports(env):
    c, rt, ids, _ = env
    R = rt.residents
    R.settings.update({"council": "morning"})
    queued = R.scheduler(datetime.now().replace(hour=9))
    kinds = sorted(j["kind"] for j in queued)
    assert kinds.count("chronicle") == 2 and "council" in kinds    # week + month recovered, Council of the morning
    assert R.scheduler(datetime.now().replace(hour=10)) == []      # never twice
    # first look at the archive: remembered, not analysed all at once; then a new document is noticed
    R.store.execute("DELETE FROM jobs")
    c.post("/api/documents", json={"title": "Nota nuova sul compost", "type": "note", "section": "03_KNOWLEDGE",
                                   "body": "Il compost a freddo richiede più tempo."})
    q = R.scheduler(datetime.now().replace(hour=11))
    assert [j["kind"] for j in q] == ["archive_review"] and q[0]["trigger"] == "import"
    # quiet hours and the 3D view: model steps are deferred, deterministic work still runs
    R.settings.update({"quiet_hours": [0, 24]})
    assert R.orch.in_quiet_hours(datetime.now().replace(hour=3))
    R.orch.set_interactive(True)
    assert c.get("/api/residents").json()["queue"]["interactive"] is True
    c.post("/api/residents/interactive", json={"active": False})
    assert R.orch.interactive is False


def test_unreachable_model_keeps_the_deterministic_work(env, monkeypatch):
    """Ollama switched off: the Council still completes with its real findings, says the model was
    unavailable, and invents no summary."""
    c, rt, ids, fake = env
    add_provider(c, "ollama", key=None)

    def refuse(request):
        raise httpx.ConnectError("connection refused", request=request)
    monkeypatch.setattr(providers, "TRANSPORT", httpx.MockTransport(refuse))
    job = c.post("/api/council/convene").json()
    run(rt)
    j = c.get(f"/api/residents/jobs/{job['id']}").json()
    assert j["status"] in ("completed", "needs_review"), j
    rep = c.get("/api/council/today").json()["report"]
    assert rep and rep["data"]["intro"] is None
    assert "Modello non disponibile" in (rep["data"]["model_note"] or "")
    assert all(ch["status"] in ("completed", "needs_review") for ch in j["children"])
    log = c.get("/api/residents/log").json()["events"]
    assert any(e["action"] == "model.unavailable" for e in log)
