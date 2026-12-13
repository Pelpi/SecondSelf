"""SELF CASTLE tests: the four towers (logical views), the Ingestion Chamber's new formats,
archives, resumable staging and the Torre Personale privacy rule.

All data is generated inside pytest's temporary directories.
"""
import io
import json
import struct
import wave
import zipfile
import zlib

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import Runtime, create_app
from app.towers import classify, normalize_key, suggest


@pytest.fixture
def client(tmp_path):
    rt = Runtime(Settings(state_dir=tmp_path / "state", vault_dir=tmp_path / "vault", device_name="pc-test"))
    rt.index.scan()
    return TestClient(create_app(rt)), rt


def new(c, title, type_="note", **kw):
    r = c.post("/api/documents", json={"title": title, "type": type_, **kw})
    assert r.status_code == 201, r.text
    return r.json()


def png(w=3, h=2) -> bytes:
    raw = b"".join(b"\x00" + b"\xff\x00\x00" * w for _ in range(h))
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def xlsx() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("xl/workbook.xml",
                   '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                   'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                   '<sheets><sheet name="Spese" sheetId="1" r:id="rId1"/></sheets></workbook>')
        z.writestr("xl/_rels/workbook.xml.rels",
                   '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>')
        z.writestr("xl/sharedStrings.xml",
                   '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                   '<si><t>Voce</t></si><si><t>Importo</t></si><si><t>Stampante 3D</t></si></sst>')
        z.writestr("xl/worksheets/sheet1.xml",
                   '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
                   '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
                   '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>249.5</v></c></row>'
                   '</sheetData></worksheet>')
    return buf.getvalue()


def wav(seconds=1) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000)
        w.writeframes(b"\x00\x00" * 8000 * seconds)
    return buf.getvalue()


# -- towers --------------------------------------------------------------------------

def test_classify_order_explicit_section_keywords_type_default():
    assert classify({"tower": "Creatività"}, "03_KNOWLEDGE") == ("creativita", "explicit")
    assert classify({}, "07_PERSONAL") == ("personale", "section")
    assert classify({}, "03_KNOWLEDGE", "Fotografia") == ("cultura", "section")
    assert classify({"category": "Clienti"}, "04_PROJECTS", "Sito per l'azienda") == ("lavoro", "keywords")
    assert classify({}, "04_PROJECTS", "Castello", type_="idea") == ("creativita", "type")
    assert classify({}, "12_INBOX", "Senza indizi") == ("cultura", "default")
    assert normalize_key("Torre del Lavoro") == "lavoro" and normalize_key("nessuna") is None


def test_tower_column_filters_facets_dashboard_and_graph(client):
    c, rt = client
    a = new(c, "Diario di dicembre", "experience")                         # 07_PERSONAL → personale
    b = new(c, "Analisi matematica", "knowledge", category="Università")   # 03_KNOWLEDGE → cultura
    p = new(c, "Gestionale clienti", "project", category="Lavoro")         # keywords → lavoro
    assert rt.index.get_by_id(a["id"])["tower"] == "personale"
    lib = c.get("/api/library", params={"tower": "lavoro"}).json()
    assert [x["id"] for x in lib["items"]] == [p["id"]] and lib["items"][0]["tower_origin"] == "keywords"
    assert {f["key"]: f["n"] for f in lib["facets"]["towers"]} == {"lavoro": 1}
    towers = {t["key"]: t["n"] for t in c.get("/api/towers").json()}
    assert towers == {"cultura": 1, "lavoro": 1, "creativita": 0, "personale": 1}
    assert {t["key"]: t["n"] for t in c.get("/api/dashboard").json()["towers"]}["personale"] == 1
    t = c.get("/api/towers/cultura").json()
    assert t["total"] == 1 and t["recent"][0]["id"] == b["id"] and t["label"] == "Torre della Cultura"
    assert c.get("/api/towers/nessuna").status_code == 404
    assert {n["id"]: n["tower"] for n in c.get("/api/graph").json()["nodes"]}[p["id"]] == "lavoro"
    assert [x["id"] for x in c.get("/api/search", params={"q": "matematica", "tower": "cultura"}).json()] == [b["id"]]
    assert c.get("/api/search", params={"q": "matematica", "tower": "lavoro"}).json() == []
    # moving a document to another tower is an explicit, reversible frontmatter change
    r = c.patch(f"/api/documents/{b['id']}", json={"set": {"tower": "creativita"}}).json()
    assert r["frontmatter"]["tower"] == "creativita" and rt.index.get_by_id(b["id"])["tower_origin"] == "explicit"
    c.patch(f"/api/documents/{b['id']}", json={"unset": ["tower"]})
    assert rt.index.get_by_id(b["id"])["tower"] == "cultura"


def test_suggest_tower_reason():
    s = suggest("preventivo_cliente_rossi.pdf", "Offerta economica per il cliente")
    assert s["tower"] == "lavoro" and "parole" in s["reason"]
    assert suggest("IMG_0042.png", kind="image")["tower"] == "creativita"
    assert suggest("foo.bin")["origin"] == "default"


# -- ingestion chamber -----------------------------------------------------------------

def stage(c, *files):
    return c.post("/api/import/preview", files=[("files", f) for f in files]).json()


def test_new_formats_are_extracted(client):
    c, _ = client
    html = b"<html><head><title>Pagina salvata</title><script>x()</script></head><body><h1>Titolo</h1>" \
           b"<p>Un <b>paragrafo</b> con <a href='https://example.org'>link</a>.</p><ul><li>uno</li></ul></body></html>"
    res = stage(c,
                ("pagina.html", html, "text/html"),
                ("dati.jsonl", b'{"a": 1, "b": "x"}\n{"a": 2, "b": "y"}\nnot json\n', "application/json"),
                ("spese.xlsx", xlsx(), "application/octet-stream"),
                ("script.py", b"def ciao():\n    return 1\n", "text/plain"),
                ("foto.png", png(3, 2), "image/png"),
                ("logo.svg", b'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><title>Logo</title>'
                             b'<text>CASTLE</text></svg>', "image/svg+xml"),
                ("voce.wav", wav(), "audio/wav"))
    by = {r["filename"]: r for r in res}
    assert all(r["ok"] for r in res), res
    h = by["pagina.html"]
    assert h["title"] == "Pagina salvata" and "# Titolo" in h["preview"] and "[link](https://example.org)" in h["preview"]
    assert "x()" not in h["preview"]
    j = by["dati.jsonl"]
    assert "| a | b |" in j["preview"] and any("1 righe" in w for w in j["warnings"])
    x = by["spese.xlsx"]
    assert "## Spese" in x["preview"] and "| Stampante 3D |  | 249.5 |" in x["preview"]
    assert by["script.py"]["preview"].startswith("```python")
    img = by["foto.png"]
    assert img["info"]["width"] == 3 and img["info"]["height"] == 2 and img["keep_attachment_required"]
    assert img["suggested_tower"]["tower"] == "creativita"
    assert by["logo.svg"]["title"] == "Logo" and "CASTLE" in by["logo.svg"]["preview"]
    w = by["voce.wav"]
    assert w["info"]["duration_s"] == 1.0 and any("Trascrizione" in m for m in w["warnings"])
    # media are always stored with their original, and images are embedded
    item = {"token": img["token"], "title": "Foto", "type": "reference", "section": "05_CREATIVE",
            "keep_attachment": False, "tower": "creativita"}
    r = c.post("/api/import/commit", json={"items": [item]}).json()[0]
    assert r["status"] == "imported", r
    doc = c.get(f"/api/documents/{r['doc']['id']}").json()
    assert doc["frontmatter"]["attachments"][0].startswith("99_ASSETS/images/")
    assert doc["frontmatter"]["tower"] == "creativita" and doc["frontmatter"]["media"]["width"] == 3
    assert doc["body"].startswith("![foto.png](")


def test_integrity_and_unknown_tower(client):
    c, _ = client
    bad = stage(c, ("finta.png", b"not an image at all", "image/png"), ("x.exe", b"MZ", "application/octet-stream"))
    assert not bad[0]["ok"] and "danneggiato" in bad[0]["error"]
    assert not bad[1]["ok"] and "non supportato" in bad[1]["error"]
    ok = stage(c, ("nota.md", b"# Nota\ntesto\n", "text/markdown"))[0]
    r = c.post("/api/import/commit", json={"items": [{"token": ok["token"], "title": "Nota", "tower": "torre-x"}]}).json()
    assert r[0]["status"] == "error" and "Edificio sconosciuto" in r[0]["error"]


def test_zip_archive_and_folder_paths_skip_vcs_and_unsafe(client):
    c, rt = client
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("progetto/README.md", "# Progetto\nDescrizione\n")
        z.writestr("progetto/src/main.ts", "export const x = 1;\n")
        z.writestr("progetto/.git/config", "[core]\n")
        z.writestr("progetto/node_modules/a/index.js", "x\n")
        z.writestr("../fuori.txt", "evil\n")
        z.writestr("annidato.zip", b"PK")
        z.writestr("dati.bin", b"\x00\x01")
    res = stage(c, ("repo.zip", buf.getvalue(), "application/zip"))
    ok = sorted(r["filename"] for r in res if r["ok"])
    assert ok == ["main.ts", "README.md"] or ok == sorted(["README.md", "main.ts"])
    assert {r["origin_path"] for r in res if r["ok"]} == {"repo/progetto/README.md", "repo/progetto/src/main.ts"}
    errors = {r["filename"]: r["error"] for r in res if not r["ok"]}
    assert "repo/../fuori.txt" in errors and "repo/annidato.zip" in errors and "repo/dati.bin" in errors
    assert not any(".git" in f or "node_modules" in f for f in errors)
    # folder upload: browser relative paths, .git skipped
    res = stage(c, ("cartella/note/idea.txt", b"Un'idea per un racconto", "text/plain"),
                ("cartella/.git/HEAD", b"ref", "text/plain"))
    assert len(res) == 1 and res[0]["origin_path"] == "cartella/note/idea.txt"
    r = c.post("/api/import/commit", json={"items": [{"token": res[0]["token"], "title": "Idea"}]}).json()[0]
    assert rt.index.get_by_id(r["doc"]["id"]) and \
        c.get(f"/api/documents/{r['doc']['id']}").json()["frontmatter"]["original_path"] == "cartella/note/idea.txt"


def test_pending_imports_survive_restart(client, tmp_path):
    c, rt = client
    s = stage(c, ("appunti.txt", b"Lezione di fisica: cinematica", "text/plain"))[0]
    # a new runtime on the same folders (as after closing the app) still sees the staged file
    rt2 = Runtime(Settings(state_dir=tmp_path / "state", vault_dir=tmp_path / "vault", device_name="pc-test"))
    c2 = TestClient(create_app(rt2))
    pend = c2.get("/api/import/pending").json()
    assert [p["token"] for p in pend] == [s["token"]] and pend[0]["suggested_tower"]["tower"] == "cultura"
    c2.delete(f"/api/import/{s['token']}")
    assert c2.get("/api/import/pending").json() == []
    f = c2.get("/api/import/formats").json()
    assert ".xlsx" in f["accept"] and ".zip" in f["accept"] and isinstance(f["ocr"], bool)


# -- privacy of the Torre Personale ---------------------------------------------------------

def test_personal_tower_never_reaches_external_provider(client):
    c, rt = client
    new(c, "Diario segreto", "experience", body="Oggi ho parlato con Marta del trasloco.\n")
    new(c, "Appunti di chimica", "knowledge", body="Il trasloco degli elettroni nelle reazioni redox.\n")
    a = rt.ai
    a.config.data["mode"] = "connected"
    a.config.data["providers"] = [{"id": "p1", "kind": "openai", "label": "Cloud", "base_url": "https://api.openai.com"}]
    sources = [{"doc_id": d["id"], "path": d["path"], "title": d["title"], "text": "x", "section": d["section"]}
               for d in rt.index.list_docs(limit=10)]
    kept, withheld = a.scope(sources, external=True)
    assert [s["title"] for s in kept] == ["Appunti di chimica"] and withheld == 1
    assert len(a.scope(sources, external=False)[0]) == 2
    a.config.data["protect_personal_tower"] = False
    assert len(a.scope(sources, external=True)[0]) == 2


def test_generation_settings_and_personal_toggle(client):
    c, _ = client
    r = c.put("/api/ai/settings", json={"protect_personal_tower": False,
                                        "generation": {"temperature": 0.2, "num_ctx": 4096, "keep_alive": "10m",
                                                       "max_concurrency": 1}}).json()
    assert r["protect_personal_tower"] is False and r["generation"]["num_ctx"] == 4096
    assert c.put("/api/ai/settings", json={"generation": {"keep_alive": "forever"}}).status_code == 422


def test_ollama_payload_uses_generation_settings():
    from app.ai.providers import Ollama
    p = Ollama("o", "http://127.0.0.1:11434", None, "Ollama")
    p.generation = {"temperature": 0.1, "num_ctx": 8192, "keep_alive": "5m", "max_concurrency": 2, "num_predict": 1024}
    pl = p._payload([{"role": "user", "content": "ciao"}], "m", "", 100, p._temp(0.3), False)
    assert pl["options"] == {"temperature": 0.1, "num_predict": 100, "num_ctx": 8192} and pl["keep_alive"] == "5m"
    assert pl["think"] is False and "think" not in pl["options"]          # top level, off by default
    pl = p._payload([], "m", "", 4096, 0.3, False)
    assert pl["options"]["num_predict"] == 1024                            # capped by the setting
    p.generation = {"think": None}
    pl = p._payload([], "m", "", 100, p._temp(0.3), False)
    assert pl["options"] == {"temperature": 0.3, "num_predict": 100} and "keep_alive" not in pl and "think" not in pl


def _ollama_with(handler):
    import httpx
    from app.ai import providers as pr
    pr.TRANSPORT = httpx.MockTransport(handler)
    p = pr.Ollama("o", "http://127.0.0.1:11434", None, "Ollama")
    p.generation = {"think": False, "num_predict": 1024}
    return p, pr


def test_ollama_reads_content_not_thinking_and_strips_inline_think():
    import json
    import httpx
    seen = []

    def h(req):
        body = json.loads(req.content)
        seen.append(body)
        if body["stream"]:
            evs = [{"message": {"thinking": "segreto"}}, {"message": {"content": "<thi"}},
                   {"message": {"content": "nk>ragiono</th"}}, {"message": {"content": "ink>\nCia"}},
                   {"message": {"content": "o!"}}, {"done": True, "done_reason": "stop"}]
            return httpx.Response(200, text="".join(json.dumps(e) + "\n" for e in evs))
        return httpx.Response(200, json={"message": {"content": "OK", "thinking": "lungo ragionamento"},
                                         "done": True, "done_reason": "stop"})
    p, pr = _ollama_with(h)
    try:
        assert p.chat([{"role": "user", "content": "x"}], "qwen3.5:4b") == "OK"
        assert "".join(p.stream([{"role": "user", "content": "x"}], "qwen3.5:4b")) == "Ciao!"
        assert all(b["think"] is False for b in seen)
    finally:
        pr.TRANSPORT = None


def test_ollama_empty_answer_cut_by_length_is_an_error_and_unsupported_think_is_retried():
    import json
    import httpx
    import pytest
    calls = []

    def h(req):
        body = json.loads(req.content)
        calls.append(body)
        if body["model"] == "old" and "think" in body:
            return httpx.Response(400, json={"error": '"old" does not support thinking'})
        if body["model"] == "old":
            return httpx.Response(200, json={"message": {"content": "Risposta"}, "done": True})
        return httpx.Response(200, json={"message": {"content": "", "thinking": "..."}, "done": True,
                                         "done_reason": "length"})
    p, pr = _ollama_with(h)
    try:
        assert p.chat([{"role": "user", "content": "x"}], "old") == "Risposta"
        assert "think" in calls[0] and "think" not in calls[1]
        with pytest.raises(pr.ProviderError, match="token"):
            p.chat([{"role": "user", "content": "x"}], "qwen3.5:4b")
    finally:
        pr.TRANSPORT = None


def test_generation_defaults_for_qwen_and_migration_of_old_defaults(tmp_path):
    import json
    from app.ai.store import AIConfig
    fresh = AIConfig(tmp_path / "a.json").data["generation"]
    assert fresh == {"temperature": 0.3, "num_ctx": 4096, "num_predict": 1024, "keep_alive": "5m",
                     "think": False, "max_concurrency": 1}
    old = tmp_path / "b.json"
    old.write_text(json.dumps({"generation": {"temperature": None, "num_ctx": None, "keep_alive": None,
                                              "max_concurrency": 1}}))
    assert AIConfig(old).data["generation"] == fresh
    chosen = tmp_path / "c.json"
    chosen.write_text(json.dumps({"generation": {"temperature": 0.7, "num_ctx": 8192, "keep_alive": None,
                                                 "max_concurrency": 2}}))
    g = AIConfig(chosen).data["generation"]
    assert g["temperature"] == 0.7 and g["num_ctx"] == 8192 and g["num_predict"] == 1024 and g["think"] is False


def test_frontend_served_with_web_types_even_if_registry_says_text_plain():
    """On Windows the registry often maps .js to text/plain: the page would stay blank."""
    import mimetypes
    import re
    from fastapi.testclient import TestClient
    from app import main as m
    if not (m.FRONTEND_DIST / "index.html").exists():
        import pytest
        pytest.skip("interface not built")
    mimetypes.add_type("text/plain", ".js")          # simulate the registry
    try:
        c = TestClient(m.create_app())
        page = c.get("/")
        assert page.headers["content-type"].startswith("text/html")
        assert "no-store" in page.headers["cache-control"]
        js = re.search(r'/assets/[^"]+\.js', page.text).group(0)
        assert c.get(js).headers["content-type"].startswith("text/javascript")
    finally:
        mimetypes.add_type("text/javascript", ".js")
