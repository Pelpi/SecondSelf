"""Phase 2 tests: knowledge management core.

All data is generated inside pytest's temporary directories.
"""
import io
import json
import time
import zipfile

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import Runtime, create_app


@pytest.fixture
def dirs(tmp_path):
    return tmp_path / "vault", tmp_path / "state"


def make_rt(dirs):
    vault, state = dirs
    rt = Runtime(Settings(state_dir=state, vault_dir=vault, device_name="pc-test"))
    rt.index.scan()
    return rt


@pytest.fixture
def client(dirs):
    rt = make_rt(dirs)
    return TestClient(create_app(rt)), rt


def new(c, title, type_="note", **kw):
    r = c.post("/api/documents", json={"title": title, "type": type_, **kw})
    assert r.status_code == 201, r.text
    return r.json()


# -- document lifecycle -------------------------------------------------------------

def test_favorite_archive_restore_duplicate(client, dirs):
    c, rt = client
    d = new(c, "Documento base", "knowledge", body="Contenuto originale\n", tags=["alpha"])
    c.post(f"/api/documents/{d['id']}/favorite", json={"value": True})
    lib = c.get("/api/library", params={"favorite": True}).json()
    assert [x["id"] for x in lib["items"]] == [d["id"]] and lib["counts"]["favorites"] == 1

    a = c.post(f"/api/documents/{d['id']}/archive", json={"value": True}).json()
    assert a["archived"] and a["frontmatter"]["archived_on"]
    assert d["id"] not in [x["id"] for x in c.get("/api/library").json()["items"]]
    assert [x["id"] for x in c.get("/api/library", params={"archived": "only"}).json()["items"]] == [d["id"]]
    # archived documents stay findable by search
    assert c.get("/api/search", params={"q": "originale"}).json()[0]["id"] == d["id"]

    r = c.post(f"/api/documents/{d['id']}/archive", json={"value": False}).json()
    assert not r["archived"] and "archived_on" not in r["frontmatter"]
    actions = [h["action"] for h in r["history"]]
    assert "archive" in actions and "restore" in actions

    dup = c.post(f"/api/documents/{d['id']}/duplicate").json()
    assert dup["id"] != d["id"] and dup["title"].endswith("(copia)")
    assert dup["body"] == r["body"] and dup["frontmatter"]["duplicated_from"] == d["id"]
    assert not dup["favorite"]


def test_patch_type_category_tags_and_protected_fields(client):
    c, _ = client
    d = new(c, "Da riclassificare", "note")
    r = c.patch(f"/api/documents/{d['id']}", json={
        "set": {"type": "decision", "category": "Lavoro", "tags": ["a", "b"], "id": "hacked"},
        "reason": "riclassificato"}).json()
    assert r["id"] == d["id"] and r["type"] == "decision" and r["category"] == "Lavoro"
    assert r["tags"] == ["a", "b"]
    r = c.patch(f"/api/documents/{d['id']}", json={"unset": ["category"]}).json()
    assert r["category"] is None


def test_relations_with_types_and_backlinks(client):
    c, _ = client
    a = new(c, "Progetto A", "project")
    b = new(c, "Decisione B", "decision")
    r = c.post(f"/api/documents/{a['id']}/relations", json={"target": b["id"], "rel": "depends_on"}).json()
    assert {"id": b["id"], "rel": "depends_on"} in r["frontmatter"]["related"]
    out = r["outgoing"]
    assert out[0]["target"] == b["id"] and out[0]["rel"] == "depends_on" and out[0]["doc"]["title"] == "Decisione B"
    bb = c.get(f"/api/documents/{b['id']}").json()
    assert bb["backlinks"][0]["id"] == a["id"] and "depends_on" in bb["backlinks"][0]["rel"]
    # invalid relation types and self links are refused
    assert c.post(f"/api/documents/{a['id']}/relations", json={"target": b["id"], "rel": "x"}).status_code == 400
    assert c.post(f"/api/documents/{a['id']}/relations", json={"target": a["id"]}).status_code == 400
    assert c.post(f"/api/documents/{a['id']}/relations", json={"target": "missing"}).status_code == 404
    g = c.get("/api/graph").json()
    assert {(e["source"], e["target"]) for e in g["edges"]} == {(a["id"], b["id"])}
    r = c.delete(f"/api/documents/{a['id']}/relations/{b['id']}").json()
    assert not r["outgoing"]
    assert not c.get(f"/api/documents/{b['id']}").json()["backlinks"]


def test_project_tasks_milestones_progress_and_conflict(client):
    c, _ = client
    body = ("## Obiettivo\nLanciare\n\n## Attività\n- [ ] Primo\n- [x] Secondo\n\n"
            "## Milestone\n- [ ] Beta\n")
    p = new(c, "Progetto con task", "project", body=body,
            extra={"priority": "high", "target_date": "2026-12-20", "objective": "Lanciare"})
    assert p["tasks_total"] == 3 and p["tasks_done"] == 1 and p["progress"] == 33
    first = next(t for t in p["tasks"] if t["text"] == "Primo")
    beta = next(t for t in p["tasks"] if t["text"] == "Beta")
    assert beta["milestone"] and not first["milestone"]
    r = c.post(f"/api/documents/{p['id']}/tasks", json={"line": first["line"], "done": True,
                                                          "base_hash": p["hash"]}).json()
    assert r["tasks_done"] == 2 and "- [x] Primo" in r["body"]
    # stale hash → conflict, nothing changed
    stale = c.post(f"/api/documents/{p['id']}/tasks", json={"line": beta["line"], "done": True,
                                                             "base_hash": p["hash"]})
    assert stale.status_code == 409
    proj = c.get("/api/projects").json()
    assert proj["items"][0]["priority"] == "high"
    assert [x["id"] for x in proj["deadlines"]] == [p["id"]]


# -- library -------------------------------------------------------------------------

def test_library_filters_sort_facets_pagination(client):
    c, _ = client
    for i in range(7):
        new(c, f"Idea {i:02d}", "idea", tags=["creativo"] + (["x"] if i % 2 else []), category="Scrittura")
    for i in range(3):
        new(c, f"Fatto {i}", "fact", tags=["x"])
    lib = c.get("/api/library", params={"limit": 4, "sort": "title"}).json()
    assert lib["total"] == 10 and len(lib["items"]) == 4 and lib["items"][0]["title"] == "Fatto 0"
    page2 = c.get("/api/library", params={"limit": 4, "offset": 8, "sort": "title"}).json()
    assert len(page2["items"]) == 2
    multi = c.get("/api/library", params={"type": "idea,fact", "tag": "x"}).json()
    assert multi["total"] == 3 + 3
    both_tags = c.get("/api/library", params={"tag": "x,creativo"}).json()
    assert both_tags["total"] == 3
    assert c.get("/api/library", params={"category": "scrittura"}).json()["total"] == 7
    facets = lib["facets"]
    assert {f["key"]: f["n"] for f in facets["types"]} == {"idea": 7, "fact": 3}
    assert any(f["key"] == "creativo" and f["n"] == 7 for f in facets["tags"])
    today = time.strftime("%Y-%m-%d")
    assert c.get("/api/library", params={"date_from": today, "date_to": today}).json()["total"] == 10
    assert c.get("/api/library", params={"date_to": "2000-01-01"}).json()["total"] == 0


def test_library_confidence_filter_and_facet(client):
    c, _ = client
    new(c, "Ipotesi aperta", "hypothesis", confidence="unverified")
    new(c, "Fatto certo", "fact", confidence="confirmed")
    new(c, "Altro fatto", "fact", confidence="confirmed")
    lib = c.get("/api/library").json()
    assert {f["key"]: f["n"] for f in lib["facets"]["confidences"]} == {"confirmed": 2, "unverified": 1}
    only = c.get("/api/library", params={"confidence": "unverified"}).json()
    assert [x["title"] for x in only["items"]] == ["Ipotesi aperta"]
    assert c.get("/api/library", params={"confidence": "unverified,confirmed"}).json()["total"] == 3


# -- search ----------------------------------------------------------------------

def test_search_filters_metadata_and_related(client):
    c, _ = client
    a = new(c, "Stampante Bambu", "reference", body="Ugelli e filamento PETG\n", tags=["stampa3d"],
            category="Maker")
    b = new(c, "Note sul laboratorio", "note", body="appunti generici\n")
    c.post(f"/api/documents/{b['id']}/relations", json={"target": a["id"]})
    # tag, category and type label are searchable
    assert c.get("/api/search", params={"q": "stampa3d"}).json()[0]["id"] == a["id"]
    assert c.get("/api/search", params={"q": "maker"}).json()[0]["id"] == a["id"]
    assert any(x["id"] == a["id"] for x in c.get("/api/search", params={"q": "riferimento"}).json())
    # documents connected to a hit are returned as "related"
    res = c.get("/api/search", params={"q": "filamento"}).json()
    rel = [x for x in res if x["id"] == b["id"]]
    assert rel and rel[0]["match"] == "related"
    # filters
    assert c.get("/api/search", params={"q": "filamento", "type": "note"}).json() == [] or \
        all(x["type"] == "note" for x in c.get("/api/search", params={"q": "filamento", "type": "note"}).json())
    assert not c.get("/api/search", params={"q": "filamento", "tag": "altro"}).json()
    sug = c.get("/api/search/suggest", params={"q": "stam"}).json()
    assert any(t["title"] == "Stampante Bambu" for t in sug["titles"])
    assert "stampa3d" in [t["tag"] for t in sug["tags"]]


# -- inbox -----------------------------------------------------------------------

def test_inbox_capture_review_and_convert(client, dirs):
    c, rt = client
    link = c.post("/api/inbox/capture", json={"kind": "link", "url": "https://example.org/a",
                                              "text": "Articolo interessante"}).json()
    assert link["inbox_status"] == "unprocessed" and link["frontmatter"]["suggested_type"] == "reference"
    idea = c.post("/api/inbox/capture", json={"kind": "idea", "text": "App per ricette\ncon foto"}).json()
    assert idea["title"] == "App per ricette" and idea["frontmatter"]["suggested_type"] == "idea"
    assert c.post("/api/inbox/capture", json={"text": "  "}).status_code == 400

    inbox = c.get("/api/inbox").json()
    assert inbox["counts"]["unprocessed"] == 2
    # inbox items are not mixed into the library
    assert c.get("/api/library").json()["total"] == 0

    c.post(f"/api/inbox/{link['id']}/status", json={"status": "in_review"})
    c.post(f"/api/inbox/{idea['id']}/status", json={"status": "rejected"})
    counts = c.get("/api/inbox", params={"status": "rejected"}).json()
    assert counts["counts"]["in_review"] == 1 and counts["items"][0]["id"] == idea["id"]
    assert (dirs[0] / idea["path"]).exists()  # rejected items are kept, never discarded
    assert c.post(f"/api/inbox/{link['id']}/status", json={"status": "accepted"}).status_code == 400

    conv = c.post(f"/api/inbox/{link['id']}/convert", json={
        "title": "Articolo su X", "type": "reference", "section": "03_KNOWLEDGE", "tags": ["web"],
        "confidence": "unverified"}).json()
    assert conv["id"] == link["id"] and conv["path"].startswith("03_KNOWLEDGE/")
    assert conv["inbox_status"] == "accepted" and conv["type"] == "reference"
    assert "https://example.org/a" in conv["body"]
    assert "suggested_type" not in conv["frontmatter"]
    assert not (dirs[0] / link["path"]).exists()
    assert c.get("/api/library").json()["total"] == 1
    assert c.get("/api/dashboard").json()["metrics"]["inbox"] == 0


# -- import ----------------------------------------------------------------------

def _docx(paragraphs):
    ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    body = "".join(
        f'<w:p><w:pPr><w:pStyle w:val="{style}"/></w:pPr><w:r><w:t>{text}</w:t></w:r></w:p>' if style
        else f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p>" for style, text in paragraphs)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", f'<?xml version="1.0"?><w:document {ns}><w:body>{body}</w:body></w:document>')
    return buf.getvalue()


def _pdf(text):
    stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode()
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
            b"/Resources << /Font << /F1 5 0 R >> >> >>",
            b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out, offsets = bytearray(b"%PDF-1.4\n"), []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    out += b"".join(b"%010d 00000 n \n" % o for o in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    return bytes(out)


def test_import_all_formats_with_attachments_and_dedup(client, dirs):
    c, rt = client
    files = [
        ("files", ("nota.md", b"---\ntitle: Nota importata\ntags: [imp]\n---\n# Titolo\n\nTesto markdown kiwi\n",
                   "text/markdown")),
        ("files", ("appunti.txt", "Appunti in testo semplice papaya àèì".encode("utf-8"), "text/plain")),
        ("files", ("dati.csv", b"nome;valore\nmela;3\npera;5\n", "text/csv")),
        ("files", ("config.json", json.dumps({"chiave": "mango"}).encode(), "application/json")),
        ("files", ("relazione.docx", _docx([("Heading1", "Capitolo uno"), (None, "Paragrafo con ananas")]),
                   "application/octet-stream")),
        ("files", ("scheda.pdf", _pdf("Documento PDF con lampone"), "application/pdf")),
        ("files", ("virus.exe", b"MZ", "application/octet-stream")),
    ]
    prev = c.post("/api/import/preview", files=files).json()
    ok = {p["filename"]: p for p in prev if p["ok"]}
    assert not next(p for p in prev if p["filename"] == "virus.exe")["ok"]
    assert ok["nota.md"]["title"] == "Nota importata" and "kiwi" in ok["nota.md"]["preview"]
    assert "papaya àèì" in ok["appunti.txt"]["preview"]
    assert "| mela | 3 |" in ok["dati.csv"]["preview"]
    assert "mango" in ok["config.json"]["preview"]
    assert "# Capitolo uno" in ok["relazione.docx"]["preview"] and "ananas" in ok["relazione.docx"]["preview"]
    assert "lampone" in ok["scheda.pdf"]["preview"]
    assert ok["scheda.pdf"]["keep_attachment_default"] and not ok["nota.md"]["keep_attachment_default"]

    items = [{"token": p["token"], "title": p["title"], "type": p["suggested_type"], "section": "03_KNOWLEDGE",
              "tags": ["import"], "keep_attachment": p["keep_attachment_default"]} for p in ok.values()]
    res = c.post("/api/import/commit", json={"items": items}).json()
    assert all(r["status"] == "imported" for r in res), res
    docs = [c.get(f"/api/documents/{r['doc']['id']}").json() for r in res]
    pdf_doc = next(d for d in docs if d["frontmatter"].get("original_filename") == "scheda.pdf")
    att = pdf_doc["frontmatter"]["attachments"][0]
    assert att.startswith("99_ASSETS/") and (dirs[0] / att).read_bytes().startswith(b"%PDF")
    assert "## Fonte" in pdf_doc["body"] and "../99_ASSETS/" in pdf_doc["body"]
    assert c.get("/api/assets", params={"path": att}).status_code == 200
    for q in ("kiwi", "papaya", "mela", "mango", "ananas", "lampone"):
        assert c.get("/api/search", params={"q": q}).json(), q

    # same bytes again → duplicate detected, not imported unless explicitly allowed
    again = c.post("/api/import/preview", files=[files[1]]).json()[0]
    assert again["duplicate_of"]["title"]
    item = {"token": again["token"], "title": "copia", "type": "note"}
    assert c.post("/api/import/commit", json={"items": [item]}).json()[0]["status"] == "duplicate"
    again = c.post("/api/import/preview", files=[files[1]]).json()[0]
    item = {"token": again["token"], "title": "copia voluta", "type": "note", "allow_duplicate": True}
    assert c.post("/api/import/commit", json={"items": [item]}).json()[0]["status"] == "imported"
    # staging is cleaned and bad tokens are refused
    assert c.delete("/api/import/zz..zz").status_code == 400
    assert c.post("/api/import/commit", json={"items": [{"token": "zz", "title": "x"}]}).json()[0]["status"] == "error"


def test_docx_with_entities_is_refused(client):
    c, _ = client
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>')
    r = c.post("/api/import/preview", files=[("files", ("bomb.docx", buf.getvalue(), "application/octet-stream"))])
    assert not r.json()[0]["ok"]


# -- dashboard, activity, recently opened --------------------------------------------

def test_dashboard_activity_and_continue(client):
    c, _ = client
    a = new(c, "Uno", "fact")
    new(c, "Due", "fact")
    p = new(c, "Progetto attivo", "project", status="active")
    c.post("/api/inbox/capture", json={"text": "Idea veloce\ncon dettagli"})
    c.post(f"/api/documents/{a['id']}/visit")
    d = c.get("/api/dashboard").json()
    m = d["metrics"]
    assert m["documents"] == 3 and m["inbox"] == 1 and m["active_projects"] == 1
    assert {x["type"]: x["n"] for x in d["by_type"]} == {"fact": 2, "project": 1}
    assert d["continue"][0]["id"] == a["id"]
    assert d["active_projects"][0]["id"] == p["id"]
    assert {x["action"] for x in d["activity"]} >= {"create", "capture"}
    assert not d["is_empty"]
    assert c.get("/api/status").json()["ai_mode"] == "local"


def test_index_rebuild_matches_scan(client, dirs):
    c, rt = client
    for i in range(5):
        new(c, f"Doc {i}", "fact", tags=["t"])
    before = c.get("/api/library").json()["total"]
    c.post("/api/index/rebuild")
    assert c.get("/api/library").json()["total"] == before == 5
    # activity is rebuilt from the synced history files
    assert len(c.get("/api/activity").json()) >= 5


# -- performance -------------------------------------------------------------------

def test_performance_with_hundreds_of_documents(dirs):
    """Generates 600 documents in the temporary vault and checks the main queries stay fast."""
    vault, _ = dirs
    rt = make_rt(dirs)
    words = ["progetto", "idea", "stampa", "design", "codice", "scrittura", "mercato", "cliente"]
    for i in range(600):
        folder = vault / "03_KNOWLEDGE" / f"gen{i % 6}"
        folder.mkdir(parents=True, exist_ok=True)
        related = f"related: [perf-{i - 1}]\n" if i else ""
        (folder / f"doc-{i}.md").write_text(
            f"---\nid: perf-{i}\ntitle: Documento {i} {words[i % 8]}\ntype: {['fact', 'idea', 'knowledge'][i % 3]}\n"
            f"tags: [{words[i % 8]}, gruppo{i % 10}]\n{related}---\n\n"
            + (f"Paragrafo {i} su {words[(i * 3) % 8]} e {words[(i * 5) % 8]}. " * 30) + "\n",
            encoding="utf-8")
    t = time.perf_counter()
    st = rt.index.scan()
    scan_s = time.perf_counter() - t
    assert st["last_changes"] >= 600
    c = TestClient(create_app(rt))
    timings = {}
    for name, fn in {
        "library": lambda: c.get("/api/library", params={"limit": 60, "sort": "title"}),
        "filtered": lambda: c.get("/api/library", params={"type": "idea,fact", "tag": "design"}),
        "search": lambda: c.get("/api/search", params={"q": "scrittura mercato"}),
        "prefix": lambda: c.get("/api/search", params={"q": "codi"}),
        "graph": lambda: c.get("/api/graph"),
        "dashboard": lambda: c.get("/api/dashboard"),
        "rescan": lambda: rt.index.scan(),
    }.items():
        t = time.perf_counter()
        r = fn()
        timings[name] = time.perf_counter() - t
        if hasattr(r, "status_code"):
            assert r.status_code == 200
    print(f"\nscan 600 docs: {scan_s:.2f}s", {k: f"{v * 1000:.0f}ms" for k, v in timings.items()})
    assert scan_s < 30
    assert c.get("/api/library").json()["total"] == 600
    assert len(c.get("/api/graph").json()["edges"]) == 599
    for k, v in timings.items():
        assert v < 2.0, (k, v)
