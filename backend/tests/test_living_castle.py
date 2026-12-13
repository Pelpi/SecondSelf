"""THE LIVING CASTLE: buildings, rooms and shelves over the one knowledge base."""
import json
import math

import pytest
from fastapi.testclient import TestClient

from app.castle import CASTLE_FILE, river_z
from app.config import Settings
from app.main import Runtime, create_app


@pytest.fixture
def client(tmp_path):
    rt = Runtime(Settings(state_dir=tmp_path / "state", vault_dir=tmp_path / "vault", device_name="pc-test"))
    rt.index.scan()
    return TestClient(create_app(rt)), rt


def new(c, title, type_="note", **kw):
    r = c.post("/api/documents", json={"title": title, "type": type_, **kw})
    assert r.status_code == 201, r.text
    return r.json()


def test_four_system_towers_with_rooms_and_no_file_written(client):
    c, rt = client
    s = c.get("/api/castle").json()
    keys = [x["slug"] for x in s["structures"]]
    assert keys[:4] == ["cultura", "lavoro", "creativita", "personale"]
    assert all(x["is_system"] for x in s["structures"][:4])
    lay = c.get("/api/castle/structures/cultura").json()
    rooms = [r["name"] for f in lay["floors"] for r in f["rooms"]]
    assert "Grande Biblioteca" in rooms and "Sala di Matematica" in rooms and lay["floors"][0]["name"] == "Piano terra"
    assert not rt.vault.abs(CASTLE_FILE).exists()          # defaults are not written until an edit


def test_documents_land_in_rooms_and_shelves_from_their_metadata(client):
    c, rt = client
    new(c, "Integrali", "knowledge", category="Matematica", tags=["analisi"])
    new(c, "Algebra lineare", "knowledge", category="Matematica")
    new(c, "Socrate", "knowledge", category="Filosofia")
    other = new(c, "Un libro qualsiasi", "reference", extra={"tower": "cultura"})
    lay = c.get("/api/castle/structures/cultura").json()
    rooms = {r["id"]: r for f in lay["floors"] for r in f["rooms"]}
    assert rooms["sala-di-matematica"]["count"] == 2 and rooms["sala-di-filosofia"]["count"] == 1
    assert rooms["grande-biblioteca"]["count"] >= 1
    room = c.get("/api/castle/structures/cultura/rooms/sala-di-matematica").json()
    shelf = room["shelves"][0]
    assert shelf["name"] == "Matematica" and shelf["count"] == 2
    assert {i["title"] for i in shelf["items"]} == {"Integrali", "Algebra lineare"}
    assert all(i["object"] in ("book", "volume", "scroll") for i in shelf["items"])
    loc = c.get(f"/api/castle/locate/{other['id']}").json()
    assert loc["structure"] == "cultura" and loc["room"] == "grande-biblioteca"
    # moving a document to another room only changes its frontmatter field
    c.patch(f"/api/documents/{other['id']}", json={"set": {"room": "sala-di-storia"}})
    assert c.get(f"/api/castle/locate/{other['id']}").json()["room"] == "sala-di-storia"


def test_build_a_house_with_rules_then_archive_restore_and_delete_without_losing_documents(client):
    c, rt = client
    d = new(c, "Kind of Blue", "reference", category="Musica", tags=["jazz"])
    before = c.get(f"/api/documents/{d['id']}").json()
    r = c.post("/api/castle/structures", json={"name": "Casa della Musica", "building_type": "house",
                                               "primary_color": "#f0e0c0", "rules": {"categories": ["musica"]},
                                               "floors": 1, "rooms_per_floor": 2, "room_names": ["Stanza degli album", "Archivio degli spartiti"]})
    assert r.status_code == 201, r.text
    h = r.json()
    assert h["slug"] == "casa-della-musica" and h["floors"] == 1 and len(h["rooms"]) == 2
    x, z = h["position"]["x"], h["position"]["z"]
    assert math.hypot(x, z) >= 9 and abs(z - river_z(x)) >= 3.3
    saved = json.loads(rt.vault.abs(CASTLE_FILE).read_text(encoding="utf-8"))
    assert any(s["slug"] == "casa-della-musica" for s in saved["structures"])
    # the document follows the rule: same file, new building
    assert c.get("/api/documents?tower=casa-della-musica").json()[0]["id"] == d["id"]
    assert c.get(f"/api/castle/locate/{d['id']}").json()["structure_name"] == "Casa della Musica"
    # system towers are protected
    assert c.post("/api/castle/structures/cultura/archive").status_code == 400
    assert c.delete("/api/castle/structures/casa-della-musica").status_code == 400   # archive first
    assert c.post("/api/castle/structures/casa-della-musica/archive").status_code == 200
    doc = c.get(f"/api/documents?limit=50").json()
    assert next(x for x in doc if x["id"] == d["id"])["tower"] != "casa-della-musica"
    assert c.post("/api/castle/structures/casa-della-musica/restore").status_code == 200
    assert c.get("/api/documents?tower=casa-della-musica").json()[0]["id"] == d["id"]
    c.post("/api/castle/structures/casa-della-musica/archive")
    assert c.delete("/api/castle/structures/casa-della-musica").status_code == 200
    after = c.get(f"/api/documents/{d['id']}").json()
    assert after["body"] == before["body"] and after["frontmatter"]["category"] == "Musica"
    assert list(rt.vault.abs("00_SYSTEM/_history/castle").glob("*.json"))     # every change kept


def test_explicit_building_and_import_into_a_custom_building(client):
    c, rt = client
    c.post("/api/castle/structures", json={"name": "Torre delle Lingue", "building_type": "tower"})
    d = new(c, "Verbi irregolari", "note", extra={"tower": "torre-delle-lingue"})
    assert c.get(f"/api/castle/locate/{d['id']}").json()["structure"] == "torre-delle-lingue"
    up = c.post("/api/import/preview", files=[("files", ("lessico.md", b"# Lessico\nparole\n", "text/markdown"))]).json()[0]
    res = c.post("/api/import/commit", json={"items": [{"token": up["token"], "title": "Lessico", "tower": "torre-delle-lingue"}]}).json()
    assert res[0]["status"] == "imported"
    assert len(c.get("/api/documents?tower=torre-delle-lingue").json()) == 2


def test_placement_never_overlaps_and_move_is_validated(client):
    c, _ = client
    made = [c.post("/api/castle/structures", json={"name": f"Casa {i}", "building_type": "house"}).json() for i in range(6)]
    made += [c.post("/api/castle/structures", json={"name": f"Torre {i}", "building_type": "tower"}).json() for i in range(3)]
    pts = [(m["position"]["x"], m["position"]["z"]) for m in made]
    for i, a in enumerate(pts):
        for b in pts[i + 1:]:
            assert math.dist(a, b) > 2.5
    # the first buildings go to the sides of the default view, never hidden behind the castle
    for x, z in (pts[0], pts[6]):
        assert abs(x * 0.78 - z * 0.62) > 8.5
    houses = pts[:6]
    assert max(math.dist(houses[0], h) for h in houses) < 12           # houses form a quarter
    bad = c.post(f"/api/castle/structures/{made[0]['slug']}/move", json={"x": 0, "z": 0})
    assert bad.status_code == 400
    assert c.post(f"/api/castle/structures/{made[0]['slug']}/move", json={"auto": True}).status_code == 200
    assert c.post("/api/castle/structures/lavoro/move", json={"auto": True}).status_code == 400


def test_find_places_and_suggestions(client):
    c, _ = client
    for i in range(3):
        new(c, f"Mondo {i}", "idea", category="Worldbuilding", extra={"tower": "creativita"})
    found = c.get("/api/castle/find", params={"q": "portami alla sala del worldbuilding"}).json()
    assert found and found[0]["structure"] == "creativita"
    assert any(p.get("room") == "sala-di-scrittura" for p in found)
    assert isinstance(c.get("/api/castle/suggestions").json(), list)


def test_private_building_is_protected_like_the_personal_tower(client):
    c, rt = client
    c.post("/api/castle/structures", json={"name": "Casa delle Relazioni", "private": True})
    d = new(c, "Note su Anna", "note", extra={"tower": "casa-delle-relazioni"})
    paths = rt.ai._personal_paths()
    assert any(d["id"] in p or "note-su-anna" in p for p in paths)


def test_external_edit_of_castle_file_is_picked_up(client):
    c, rt = client
    c.post("/api/castle/structures", json={"name": "Casa dei Viaggi"})
    p = rt.vault.abs(CASTLE_FILE)
    data = json.loads(p.read_text(encoding="utf-8"))
    for s in data["structures"]:
        if s["slug"] == "casa-dei-viaggi":
            s["name"] = "Casa dei Viaggi (sincronizzata)"
    import os, time
    p.write_text(json.dumps(data), encoding="utf-8")
    os.utime(p, ns=(time.time_ns() + 10**9, time.time_ns() + 10**9))
    names = [s["name"] for s in c.get("/api/castle").json()["structures"]]
    assert "Casa dei Viaggi (sincronizzata)" in names
