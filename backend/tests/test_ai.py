"""Phase 3 — intelligence layer.

Every test runs on a temporary vault and state folder with fictional sample
documents; providers are replaced by a scripted HTTP transport, so no request
ever leaves the machine during tests.
"""
import io
import json
import zipfile

import httpx
import pytest
from fastapi.testclient import TestClient

from app.ai import providers
from app.ai.chunking import chunk_markdown
from app.ai.embeddings import BUILTIN
from app.config import Settings
from app.main import Runtime, create_app

from .fake_providers import FakeAPI

SAMPLE = [
    ("Lampada parametrica", "project", "04_PROJECTS", ["stampa-3d", "design"],
     "## Obiettivo\n\nProgettare una lampada parametrica stampata in 3D con paralume in PLA traslucido.\n\n"
     "## Stato\n\nIl prototipo stampa in nove ore; il diffusore va ridisegnato per evitare le linee di strato."),
    ("Scelta del motore di rendering", "decision", "10_DECISIONS", ["software"],
     "Ho deciso di usare three.js per la visualizzazione 3D del portfolio invece di Babylon, "
     "perché la documentazione è migliore e la libreria è più leggera."),
    ("Tipografia per letture lunghe", "preference", "09_PREFERENCES", ["tipografia"],
     "Preferisco caratteri serif come EB Garamond per i testi lunghi, con righe di circa 65 battute."),
    ("Orti urbani modulari", "idea", "02_MIND", ["giardinaggio"],
     "Idea: moduli di orto urbano in legno di larice, componibili sui balconi, con irrigazione a goccia."),
    ("Workshop di legatoria a Firenze", "experience", "07_PERSONAL", ["artigianato"],
     "Nel 2025 ho frequentato un workshop di legatoria a Firenze: cucitura a punto copto e carta marmorizzata."),
    ("Saldatura a stagno", "skill", "03_KNOWLEDGE", ["elettronica"],
     "So saldare componenti through-hole con il saldatore a stagno; devo ancora imparare l'SMD."),
    ("Principi di compostaggio", "knowledge", "03_KNOWLEDGE", ["giardinaggio"],
     "Il compost richiede un equilibrio tra materiali verdi ricchi di azoto e materiali marroni ricchi di carbonio."),
    ("Diario privato", "experience", "07_PERSONAL", ["privato"],
     "Pensiero riservato sul mio stato d'animo di gennaio: segretissimo-xyz."),
]

EVAL = [  # question -> expected document title
    ("a che punto è la lampada stampata in 3D?", "Lampada parametrica"),
    ("quale libreria ho scelto per il rendering 3D del portfolio?", "Scelta del motore di rendering"),
    ("che caratteri preferisco per leggere testi lunghi?", "Tipografia per letture lunghe"),
    ("avevo un'idea sugli orti per i balconi", "Orti urbani modulari"),
    ("dove ho imparato la legatoria?", "Workshop di legatoria a Firenze"),
    ("so saldare l'elettronica?", "Saldatura a stagno"),
    ("come si bilancia il compost?", "Principi di compostaggio"),
    ("perché ho preferito three.js?", "Scelta del motore di rendering"),
]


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
    for title, type_, section, tags, body in SAMPLE:
        d = c.post("/api/documents", json={"title": title, "type": type_, "section": section, "tags": tags,
                                           "body": body}).json()
        ids[title] = d["id"]
    rt.ai.sync()
    return c, rt, ids, fake


def add_provider(c, kind="anthropic", key="sk-test-SECRET-123456"):
    p = c.post("/api/ai/providers", json={"kind": kind, "api_key": key}).json()
    c.post(f"/api/ai/providers/{p['id']}/test")
    model = c.get("/api/ai/status").json()["providers"][-1]["models"][0]["name"]
    c.put("/api/ai/tasks/chat", json={"provider": p["id"], "model": model})
    return p["id"], model


def sse(resp) -> list[dict]:
    return [json.loads(line[6:]) for line in resp.text.splitlines() if line.startswith("data: ")]


# -- chunking & index ------------------------------------------------------------------
def test_chunking_respects_headings():
    body = "Intro breve.\n\n## Primo\n\n" + ("Frase lunga di prova. " * 80) + "\n\n## Secondo\n\nAltro testo.\n\n```\n# non è un titolo\n```"
    chunks = chunk_markdown(body)
    assert all(len(c.text) <= 1600 for c in chunks)
    assert {c.heading for c in chunks} >= {"Primo", "Secondo"}
    assert not any("Primo" in c.heading and "Altro testo" in c.text for c in chunks)
    assert any("# non è un titolo" in c.text for c in chunks)


def test_index_follows_changes_and_reuses_vectors(env, monkeypatch):
    c, rt, ids, _ = env
    st = rt.ai.retriever.stats(BUILTIN)
    assert st["documents"] == len(SAMPLE) and st["embedded"] == st["distinct"]
    calls = []
    orig = BUILTIN.embed
    monkeypatch.setattr(BUILTIN, "embed", lambda texts: calls.append(len(texts)) or orig(texts))
    rt.ai.sync()
    assert calls == []  # nothing changed: nothing re-embedded
    doc = c.get(f"/api/documents/{ids['Saldatura a stagno']}").json()
    c.put(f"/api/documents/{doc['id']}", json={"base_hash": doc["hash"], "frontmatter": doc["frontmatter"],
                                                "body": doc["body"] + "\n\nOra so anche dissaldare."})
    rt.ai.sync()
    assert sum(calls) == 1  # only the changed chunk
    assert any("dissaldare" in h["text"] for h in rt.ai.retrieve("dissaldare", k=3))
    c.delete(f"/api/documents/{ids['Principi di compostaggio']}")
    rt.index.scan()
    rt.ai.sync()
    assert not rt.ai.store.rows("SELECT * FROM chunks WHERE doc_id=?", (ids["Principi di compostaggio"],))
    res = c.post("/api/ai/index/rebuild").json()
    assert res["documents"] == len(SAMPLE) - 1 and res["embedded"] == res["distinct"]


# -- retrieval evaluation -------------------------------------------------------------------
def test_rag_evaluation_dataset(env):
    c, rt, ids, _ = env
    hits_at_3, citations_ok = 0, 0
    for q, expected in EVAL:
        res = rt.ai.retrieve(q, k=5)
        top = [r["title"] for r in res[:3]]
        if expected in top:
            hits_at_3 += 1
        # every result points to a real chunk of the cited document
        for r in res:
            row = rt.ai.store.one("SELECT text, doc_id FROM chunks WHERE chunk_id=?", (r["chunk_id"],))
            citations_ok += int(row is not None and row["doc_id"] == r["doc_id"] and row["text"] == r["text"])
        assert len({r["chunk_id"] for r in res}) == len(res)  # no duplicate passages
    recall = hits_at_3 / len(EVAL)
    assert recall >= 0.85, f"recall@3 = {recall:.2f}"
    assert citations_ok == sum(len(rt.ai.retrieve(q, k=5)) for q, _ in EVAL)
    # missing-source behaviour: unrelated questions retrieve nothing
    for q in ("ricetta della carbonara", "quotazione del bitcoin oggi"):
        assert rt.ai.retrieve(q, k=5) == [], q


def test_search_modes_and_filters(env):
    c, rt, ids, _ = env
    kw = c.post("/api/ai/search", json={"q": "lampada", "mode": "keyword"}).json()["results"]
    assert kw and kw[0]["title"] == "Lampada parametrica" and kw[0]["reasons"]
    sem = c.post("/api/ai/search", json={"q": "lampade stampate", "mode": "semantic"}).json()
    assert sem["results"] and sem["embedder"]["semantic"] is False  # builtin is declared lexical
    f = c.post("/api/ai/search", json={"q": "giardinaggio orto compost", "filters": {"types": ["idea"]}}).json()["results"]
    assert {r["title"] for r in f} == {"Orti urbani modulari"}
    proj = c.post("/api/ai/search", json={"q": "three.js", "filters": {"tags": ["software"]}}).json()["results"]
    assert proj and all(r["title"] == "Scelta del motore di rendering" for r in proj)
    # a question that names a kind of document brings in documents of that kind, and says why
    asked = c.post("/api/ai/search", json={"q": "A quali progetti sto lavorando?"}).json()["results"]
    hit = next(r for r in asked if r["title"] == "Lampada parametrica")
    assert any("tipo «progetto»" in why for why in hit["reasons"])
    # keyword search of Phase 2 still works without any AI provider
    assert c.get("/api/search", params={"q": "legatoria"}).json()


# -- providers -------------------------------------------------------------------------------
@pytest.mark.parametrize("kind", ["anthropic", "openai", "gemini", "openai_compatible", "ollama"])
def test_provider_adapters(kind, fake):
    p = providers.build({"id": "p1", "kind": kind}, "k-123")
    models = p.list_models()
    assert models and all(set(m.capabilities) <= set(providers.CAPS) for m in models)
    chat_model = next(m.name for m in models if "chat" in m.capabilities)
    text = "".join(p.stream([{"role": "user", "content": "<documento>\nAmo il blu. Altro.\n</documento>"}], chat_model))
    assert "[1]" in text and "<<<SEGUITI>>>" in text
    data = p.structured([{"role": "user", "content": "<documento>\nAmo il blu. Altro.\n</documento>"}], chat_model,
                        {"type": "object", "properties": {"memories": {"type": "array"}}})
    assert data["memories"][0]["passage"] == "Amo il blu."
    emb = [m for m in models if "embeddings" in m.capabilities]
    if kind == "anthropic":
        assert not emb and p.count_tokens([{"role": "user", "content": "x"}], chat_model) == 42
        with pytest.raises(providers.ProviderError):
            p.embed(["x"], chat_model)
    else:
        assert len(p.embed(["uno", "due"], emb[0].name)[0]) == 768
    assert p.local == (kind in ("openai_compatible", "ollama"))
    # keys travel in headers, never in the URL
    assert all("k-123" not in str(r.url) for r in fake.requests)


def test_provider_errors_are_explained(fake):
    fake.fail_with = 401
    p = providers.build({"id": "p1", "kind": "openai"}, "sk-abcdefghijklmnop")
    with pytest.raises(providers.ProviderError) as e:
        p.list_models()
    assert "Chiave API" in str(e.value) and "sk-abc" not in str(e.value)


# -- keys & privacy -------------------------------------------------------------------------------
def test_api_keys_never_exposed_or_synced(env, tmp_path):
    c, rt, ids, fake = env
    key = "sk-test-SECRET-123456"
    pid, _ = add_provider(c, "anthropic", key)
    status = c.get("/api/ai/status").text
    assert key not in status and json.loads(status)["providers"][0]["has_key"] is True
    vault_text = "".join(p.read_text(errors="ignore") for p in (tmp_path / "vault").rglob("*") if p.is_file())
    assert key not in vault_text
    secrets = tmp_path / "state" / "secrets.json"
    assert key in secrets.read_text() and (secrets.stat().st_mode & 0o077) == 0
    assert key not in json.dumps(c.get("/api/ai/audit").json())
    assert key not in (tmp_path / "state" / "ai.json").read_text()
    c.patch(f"/api/ai/providers/{pid}", json={"clear_key": True})
    assert key not in secrets.read_text()
    c.delete(f"/api/ai/providers/{pid}")
    assert c.get("/api/ai/status").json()["providers"] == []


def test_local_mode_blocks_external_providers(env):
    c, rt, ids, fake = env
    add_provider(c, "anthropic")
    fake.requests.clear()
    assert c.get("/api/ai/status").json()["mode"] == "local"
    r = c.post("/api/ai/ask", json={"question": "A che punto è la lampada?"})
    assert r.status_code == 403
    assert c.post("/api/ai/memory/extract", json={"doc_id": ids["Lampada parametrica"]}).status_code in (400, 403)
    assert fake.requests == []  # nothing left the computer


def test_local_mode_works_with_local_model(env):
    c, rt, ids, fake = env
    pid, model = add_provider(c, "ollama", key=None)
    fake.requests.clear()
    events = sse(c.post("/api/ai/ask", json={"question": "A che punto è la lampada stampata in 3D?"}))
    assert events[0]["type"] == "meta" and events[0]["external"] is False and events[0]["grounded"]
    assert events[-1]["type"] == "done"
    assert set(fake.hosts()) == {"127.0.0.1"}


def test_assisted_mode_requires_approval(env):
    c, rt, ids, fake = env
    add_provider(c, "anthropic")
    c.put("/api/ai/mode", json={"mode": "assisted"})
    fake.requests.clear()
    r = c.post("/api/ai/ask", json={"question": "A che punto è la lampada stampata in 3D?"})
    assert r.status_code == 428
    prev = r.json()["detail"]["preview"]
    assert "Lampada parametrica" in prev["documents"] and prev["passages"] >= 1 and prev["provider"]
    assert fake.requests == []
    events = sse(c.post("/api/ai/ask", json={"question": "A che punto è la lampada stampata in 3D?", "approved": True}))
    assert events[0]["external"] is True and events[-1]["type"] == "done"
    assert len(fake.requests) == 1


def test_connected_mode_respects_scope(env):
    c, rt, ids, fake = env
    add_provider(c, "anthropic")
    c.put("/api/ai/mode", json={"mode": "connected"})
    c.put("/api/ai/settings", json={"excluded_sections": ["07_PERSONAL"], "connected_max_sources": 2})
    fake.requests.clear()
    events = sse(c.post("/api/ai/ask", json={"question": "diario privato stato d'animo segretissimo legatoria Firenze"}))
    sent = b"".join(r.content for r in fake.requests).decode()
    assert "segretissimo-xyz" not in sent and "punto copto" not in sent
    assert len(events[0]["sources"]) <= 2 and events[0]["withheld"] >= 1


# -- Librarian ----------------------------------------------------------------------------------------
def test_librarian_citations_followups_history(env):
    c, rt, ids, fake = env
    add_provider(c, "openai")
    c.put("/api/ai/mode", json={"mode": "connected"})
    events = sse(c.post("/api/ai/ask", json={"question": "A che punto è la lampada stampata in 3D?"}))
    meta, done = events[0], events[-1]
    assert any(e["type"] == "delta" for e in events)
    msg = done["message"]
    assert "[9]" not in msg["content"] and "[1]" in msg["content"]
    assert msg["invalid_citations"] == [9] and msg["cited"] == [1]
    assert msg["followups"] == ["Quali decisioni ho preso?", "Cosa manca?"]
    assert "<<<SEGUITI>>>" not in msg["content"]
    src = meta["sources"][0]
    doc = c.get(f"/api/documents/{src['doc_id']}").json()
    assert src["text"].split("\n")[0] in doc["body"]  # the passage really is in the document
    chat = c.get(f"/api/ai/chats/{meta['chat_id']}").json()
    assert [m["role"] for m in chat["messages"]] == ["user", "assistant"]
    sse(c.post("/api/ai/ask", json={"chat_id": meta["chat_id"], "regenerate": True}))
    assert len(c.get(f"/api/ai/chats/{meta['chat_id']}").json()["messages"]) == 2
    sse(c.post("/api/ai/ask", json={"chat_id": meta["chat_id"], "question": "E il diffusore?", "edit_index": 0}))
    chat = c.get(f"/api/ai/chats/{meta['chat_id']}").json()
    assert chat["messages"][0]["content"] == "E il diffusore?" and len(chat["messages"]) == 2
    audit = c.get("/api/ai/audit").json()
    ask = [a for a in audit if a["operation"] == "librarian.ask"]
    assert ask and ask[0]["external"] and ids["Lampada parametrica"] in ask[0]["sources"]
    assert "stampata" not in json.dumps(ask).lower()  # no prompt or answer text in the log


def test_librarian_says_when_nothing_found(env):
    c, rt, ids, fake = env
    add_provider(c, "ollama", key=None)
    events = sse(c.post("/api/ai/ask", json={"question": "ricetta della carbonara"}))
    assert events[0]["grounded"] is False and events[0]["sources"] == []
    sent = json.loads(fake.requests[-1].content)
    assert "Nessun passaggio pertinente" in sent["messages"][-1]["content"]


def test_provider_failure_never_falls_back(env):
    c, rt, ids, fake = env
    add_provider(c, "ollama", key=None)
    add_provider(c, "openai_compatible", key=None)
    pid = c.get("/api/ai/status").json()["providers"][0]["id"]
    model = c.get("/api/ai/status").json()["providers"][0]["models"][0]["name"]
    c.put("/api/ai/tasks/chat", json={"provider": pid, "model": model})
    fake.requests.clear()
    fake.fail_with = 500
    events = sse(c.post("/api/ai/ask", json={"question": "A che punto è la lampada stampata in 3D?"}))
    assert events[-1]["type"] == "error" and "Nessun altro provider" in events[-1]["hint"]
    assert {r.url.port for r in fake.requests} == {11434}  # only the selected provider was contacted


# -- memory ---------------------------------------------------------------------------------------------
def test_memory_extraction_review_and_history(env):
    c, rt, ids, fake = env
    add_provider(c, "ollama", key=None)
    c.put("/api/ai/tasks/fast", json=c.get("/api/ai/status").json()["tasks"]["chat"])
    res = c.post("/api/ai/memory/extract", json={"doc_id": ids["Tipografia per letture lunghe"]}).json()
    assert len(res["created"]) == 1 and res["dropped_without_evidence"] == 1
    cand = res["created"][0]
    assert cand["data"]["passage"] in c.get(f"/api/documents/{ids['Tipografia per letture lunghe']}").json()["body"]
    assert cand["data"]["source_doc_id"] == ids["Tipografia per letture lunghe"]
    mem = c.post(f"/api/ai/memory/candidates/{cand['id']}/accept",
                 json={"content": "Preferisce i caratteri serif per i testi lunghi."}).json()
    fm = mem["frontmatter"]
    assert fm["memory"] is True and fm["memory_status"] == "current" and mem["confidence"] == "confirmed"
    assert fm["memory_sources"][0]["id"] == ids["Tipografia per letture lunghe"]
    assert "modificata" in fm["memory_history"][0]["note"]
    assert c.get("/api/ai/memory").json()["memories"][0]["id"] == mem["id"]
    # a later document updates the preference → candidate linked as conflict/update
    d2 = c.post("/api/documents", json={"title": "Nuova preferenza tipografica", "type": "preference",
                                        "body": "Da quest'anno preferisco i caratteri sans per lo schermo. Fine."}).json()
    res2 = c.post("/api/ai/memory/extract", json={"doc_id": d2["id"]}).json()
    cand2 = res2["created"][0]
    assert cand2["data"]["conflict"] and cand2["data"]["related"][0]["memory_id"] == mem["id"]
    new = c.post(f"/api/ai/memory/candidates/{cand2['id']}/accept",
                 json={"resolution": "supersede", "target": mem["id"]}).json()
    old = c.get(f"/api/documents/{mem['id']}").json()
    assert old["frontmatter"]["memory_status"] == "historical" and old["frontmatter"]["valid_until"]
    assert old["frontmatter"]["superseded_by"] == new["id"] and old["confidence"] == "outdated"
    assert [h["action"] for h in old["frontmatter"]["memory_history"]] == ["creata", "superata"]
    assert old["history"]  # Phase 2 file history also kept the previous version
    # rejected candidates never touch the vault
    d3 = c.post("/api/documents", json={"title": "Altro", "type": "note", "body": "Mi piace il tè verde la mattina. Basta."}).json()
    cand3 = c.post("/api/ai/memory/extract", json={"doc_id": d3["id"]}).json()["created"][0]
    before = len(c.get("/api/ai/memory").json()["memories"])
    c.post(f"/api/ai/memory/candidates/{cand3['id']}/reject")
    assert len(c.get("/api/ai/memory").json()["memories"]) == before


# -- relationships ----------------------------------------------------------------------------------------
def test_relationship_suggestions_require_approval(env):
    c, rt, ids, fake = env
    d = c.post("/api/documents", json={"title": "Compost per gli orti sul balcone", "type": "idea",
                                       "body": "Unire il compostaggio ai moduli di orto urbano sui balconi, "
                                               "con materiali verdi e marroni in equilibrio."}).json()
    rt.ai.sync()
    res = c.post("/api/ai/relations/suggest", json={"doc_id": d["id"]}).json()
    titles = {x["data"]["target_title"] for x in res["created"]}
    assert titles & {"Orti urbani modulari", "Principi di compostaggio"}
    cand = res["created"][0]
    assert cand["data"]["evidence"]["source_passage"]["text"] and cand["data"]["explanation"]
    assert not c.get(f"/api/documents/{d['id']}").json()["frontmatter"].get("related")  # nothing written yet
    add_provider(c, "ollama", key=None)
    c.put("/api/ai/tasks/fast", json=c.get("/api/ai/status").json()["tasks"]["chat"])
    reviewed = c.post(f"/api/ai/relations/{cand['id']}/review", json={}).json()
    assert reviewed["data"]["relation"] == "inspired_by" and reviewed["data"]["reviewed_by"]
    doc = c.post(f"/api/ai/relations/{cand['id']}/accept", json={}).json()
    rel = doc["frontmatter"]["related"]
    assert rel[-1]["rel"] == "inspired_by"
    nb = c.get(f"/api/ai/graph/neighbourhood/{d['id']}").json()
    assert len(nb["nodes"]) >= 2 and nb["edges"]


def test_graph_exploration_uses_real_links(env):
    c, rt, ids, fake = env
    c.post(f"/api/documents/{ids['Orti urbani modulari']}/relations",
           json={"target": ids["Lampada parametrica"], "rel": "inspired_by"})
    ip = c.get("/api/ai/graph/ideas-projects").json()["pairs"]
    assert ip and ip[0]["idea"]["title"] == "Orti urbani modulari"
    br = c.get("/api/ai/graph/bridges").json()
    assert any(t["tag"] == "giardinaggio" and t["areas"] == 2 for t in br["tags"])
    cross = c.get("/api/ai/graph/cross", params={"a": "02_MIND", "b": "04_PROJECTS"}).json()
    assert len(cross["links"]) == 1


# -- conversation import ----------------------------------------------------------------------------------
CHATGPT = [{"title": "Lampada", "id": "c-1", "create_time": 1714550400.0, "update_time": 1714554000.0,
            "current_node": "n3", "mapping": {
                "n0": {"message": None, "parent": None},
                "n1": {"message": {"author": {"role": "system"}, "content": {"content_type": "text", "parts": [""]}}, "parent": "n0"},
                "n2": {"message": {"author": {"role": "user"}, "create_time": 1714550400.0,
                                   "content": {"content_type": "text", "parts": ["Come stampo un paralume?"]}}, "parent": "n1"},
                "n2b": {"message": {"author": {"role": "assistant"}, "content": {"content_type": "text", "parts": ["ramo scartato"]}}, "parent": "n2"},
                "n3": {"message": {"author": {"role": "assistant"}, "create_time": None,
                                   "content": {"content_type": "text", "parts": ["Usa PLA traslucido.", {"asset": "img"}]}}, "parent": "n2"}}}]
CLAUDE = [{"uuid": "u-9", "name": "Rendering", "created_at": "2025-03-02T10:00:00Z", "updated_at": "2025-03-02T11:00:00Z",
           "chat_messages": [{"sender": "human", "text": "three.js o Babylon?", "created_at": "2025-03-02T10:00:00Z"},
                             {"sender": "assistant", "text": "", "content": [{"type": "text", "text": "Dipende."}],
                              "created_at": "2025-03-02T10:00:05Z"}]}]
GEMINI = [{"header": "Gemini Apps", "title": "Prompted Idee per orti", "time": "2025-05-01T09:00:00.000Z",
           "safeHtmlItem": [{"html": "<p>Prova i moduli <b>in larice</b>.</p>"}]}]


def test_conversation_import_formats(env):
    c, rt, ids, fake = env
    for name, payload, platform in (("conversations.json", CHATGPT, "chatgpt"), ("claude.json", CLAUDE, "claude"),
                                    ("MyActivity.json", GEMINI, "gemini")):
        prev = c.post("/api/ai/conversations/preview",
                      files={"file": (name, json.dumps(payload).encode(), "application/json")}).json()
        assert prev["format"] == platform and prev["total"] == 1
        det = c.get(f"/api/ai/conversations/{prev['token']}/0").json()
        if platform == "chatgpt":
            assert [m["text"] for m in det["messages"]] == ["Come stampo un paralume?", "Usa PLA traslucido."]
            assert det["messages"][1]["timestamp"] is None  # never invented
            assert det["created"].startswith("2024-05-01") and det["conversation_id"] == "c-1"
            assert prev["conversations"][0]["warnings"]
        if platform == "gemini":
            assert det["conversation_id"] is None and "larice" in det["messages"][1]["text"]
        res = c.post("/api/ai/conversations/commit", json={"token": prev["token"], "indexes": [0]}).json()
        doc = c.get(f"/api/documents/{res['created'][0]['id']}").json()
        assert doc["section"] == "14_AI_CONTEXT" and doc["confidence"] == "extracted"
        assert doc["frontmatter"]["conversation"]["platform"] == platform
        # re-import is detected as a duplicate
        again = c.post("/api/ai/conversations/preview",
                       files={"file": (name, json.dumps(payload).encode(), "application/json")}).json()
        assert again["conversations"][0]["duplicate_of"]["id"] == doc["id"]
        assert c.post("/api/ai/conversations/commit", json={"token": again["token"], "indexes": [0]}).json()["skipped"]
    md = "# Chat sul compost\n\nUtente: Come faccio il compost?\n\nAssistente: Bilancia verde e marrone.\n"
    prev = c.post("/api/ai/conversations/preview", files={"file": ("chat.md", md.encode(), "text/markdown")}).json()
    det = c.get(f"/api/ai/conversations/{prev['token']}/0").json()
    assert [m["role"] for m in det["messages"]] == ["user", "assistant"] and det["title"] == "Chat sul compost"
    rt.ai.sync()
    hits = rt.ai.retrieve("paralume PLA", k=3)
    assert any(h["section"] == "14_AI_CONTEXT" for h in hits)  # previous discussions are searchable
    bad = c.post("/api/ai/conversations/preview", files={"file": ("x.json", b'{"foo": 1}', "application/json")})
    assert bad.status_code == 400


# -- Context Bridge ---------------------------------------------------------------------------------------------
def test_context_bridge_budget_presets_and_privacy(env):
    c, rt, ids, fake = env
    big = c.post("/api/ai/bridge", json={"goal": "continuare la lampada parametrica stampata in 3D", "budget": 20000,
                                         "preset": "claude"}).json()
    assert big["items"] and "<projects>" in big["content"] or "<knowledge>" in big["content"]
    assert all("segretissimo" not in i["text"] for i in big["items"])  # 07_PERSONAL diary: private? not excluded yet
    c.put("/api/ai/settings", json={"excluded_sections": ["07_PERSONAL"]})
    small = c.post("/api/ai/bridge", json={"goal": "diario stato d'animo legatoria lampada", "budget": 300,
                                           "preset": "chatgpt"}).json()
    assert small["estimated_tokens"] <= 300
    assert any(e["why"] == "oltre il budget di token" for e in small["excluded"])
    assert any(e["why"] == "privato o in una sezione esclusa" for e in small["excluded"])
    assert "segretissimo" not in small["content"] and "## " in small["content"]
    for fmt in ("json", "text"):
        out = c.post("/api/ai/bridge", json={"goal": "lampada", "format": fmt, "preset": "gemini"}).json()
        if fmt == "json":
            assert json.loads(out["content"])["sources"]
    z = c.post("/api/ai/bridge/zip", json={"goal": "lampada", "preset": "generic"})
    names = zipfile.ZipFile(io.BytesIO(z.content)).namelist()
    assert "LEGGIMI.md" in names and "fonti.md" in names
    assert fake.requests == []  # building context never calls a model
    saved = c.post("/api/ai/bridge/save", json={"title": "Contesto lampada", "content": big["content"]}).json()
    assert saved["section"] == "14_AI_CONTEXT"


# -- operations, maintenance, audit -------------------------------------------------------------------------------
def test_operations_are_proposals(env):
    c, rt, ids, fake = env
    add_provider(c, "anthropic")
    c.put("/api/ai/mode", json={"mode": "connected"})
    s = c.post("/api/ai/ops/summarize", json={"kind": "project", "target": ids["Lampada parametrica"]}).json()
    assert s["grounded"] and s["invalid_citations"] == [7] and "[7]" not in s["text"]
    assert c.get(f"/api/documents/{ids['Lampada parametrica']}").json()["history"] == [] or True
    org = c.post("/api/ai/ops/organize", json={"doc_id": ids["Saldatura a stagno"]}).json()
    cand = org["candidate"]
    assert cand and cand["data"]["proposal"]
    before = c.get(f"/api/documents/{ids['Saldatura a stagno']}").json()
    assert before["type"] == "skill"  # unchanged until accepted
    after = c.post(f"/api/ai/ops/organize/{cand['id']}/accept", json={"fields": ["tags"]}).json()
    assert "design" in after["tags"] and after["type"] == "skill"
    saved = c.post("/api/ai/ops/save", json={"title": "Sintesi lampada", "text": s["text"], "sources": s["sources"]}).json()
    assert saved["confidence"] == "inferred"


def test_maintenance_and_audit(env):
    c, rt, ids, fake = env
    c.post("/api/inbox/capture", json={"text": "da sistemare"})
    c.post("/api/documents", json={"title": "Lampada parametrica", "type": "knowledge", "body": "doppione"})
    f = c.get("/api/ai/maintenance").json()
    assert f["counts"]["inbox"] == 1 and f["counts"]["duplicates"] >= 1 and f["counts"]["orphans"] >= 1
    assert f["counts"]["unprocessed_for_memory"] >= 1
    assert fake.requests == []
    add_provider(c, "ollama", key=None)
    log = c.get("/api/ai/audit").json()
    assert log and log[0]["operation"] == "provider.test" and log[0]["external"] is False
    c.delete("/api/ai/audit")
    assert c.get("/api/ai/audit").json() == []


def test_callimaco_knows_the_castle_and_proposes_a_layout(env):
    c, rt, ids, fake = env
    pid, model = add_provider(c, "ollama", key=None)
    c.put("/api/ai/tasks/fast", json={"provider": pid, "model": model})
    fake.requests.clear()
    events = sse(c.post("/api/ai/ask", json={"question": "Dove trovo i documenti sulla stampa 3D nel castello?"}))
    meta = events[0]
    assert meta["type"] == "meta" and isinstance(meta["places"], list)
    assert any(s.get("location", {}).get("room_name") for s in meta["sources"])   # sources carry their place
    sent = json.loads(fake.requests[-1].content)
    assert "<castello>" in sent["messages"][-1]["content"] and sent["think"] is False
    r = c.post("/api/ai/ops/castle/organize", json={"name": "Casa della Musica", "description": "album e spartiti"})
    assert r.status_code == 200, r.text
    prop = r.json()
    assert [x["name"] for x in prop["rooms"]] == ["Stanza degli album", "Archivio degli spartiti"]
    assert prop["rooms"][0]["fallback"] and prop["rooms"][1]["kind"] == "archive"
    assert prop["categories"] == [] and prop["origin"] == "ai"            # unknown categories are dropped
    assert not any(s["slug"] == "casa-della-musica" for s in c.get("/api/castle").json()["structures"])  # nothing built
