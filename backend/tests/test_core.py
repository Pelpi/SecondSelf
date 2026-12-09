"""Core tests: vault, persistence, history, sync safety, search, API basics.

Every test runs on a temporary vault + state dir: the user's real knowledge base
is never touched.
"""
import os

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import Runtime, create_app


@pytest.fixture
def dirs(tmp_path):
    return tmp_path / "vault", tmp_path / "state"


def make_rt(dirs, device="pc-test"):
    vault, state = dirs
    rt = Runtime(Settings(state_dir=state, vault_dir=vault, device_name=device))
    rt.index.scan()
    return rt


def onboard(c, *keys):
    return c.post("/api/onboarding", json={"keys": list(keys)}).json()["created"]


@pytest.fixture
def client(dirs):
    rt = make_rt(dirs)
    return TestClient(create_app(rt)), rt


def test_vault_structure_and_no_automatic_seed(dirs):
    rt = make_rt(dirs)
    vault = dirs[0]
    for s in ("00_SYSTEM", "01_IDENTITY", "12_INBOX", "14_AI_CONTEXT", "99_ASSETS"):
        assert (vault / s).is_dir()
    assert (vault / "00_SYSTEM/_templates/project.md").exists()
    assert (vault / ".stignore").exists()
    # Phase 2: no personal drafts are written without the user's choice
    assert rt.index.get_by_id("seed-agatha") is None
    assert rt.index.scalar("SELECT count(*) FROM documents WHERE COALESCE(type,'') != 'system'") == 0
    # state (index) is outside the vault
    assert not any(p.suffix == ".db" for p in vault.rglob("*"))


def test_onboarding_creates_only_selected_drafts(client):
    c, rt = client
    cands = c.get("/api/onboarding").json()
    assert len(cands) >= 15 and not any(x["exists"] for x in cands)
    assert onboard(c, "seed-agatha", "topic-obiettivi", "nope") == ["seed-agatha", "topic-obiettivi"]
    agatha = rt.index.get_by_id("seed-agatha")
    assert agatha["status"] == "unknown" and agatha["confidence"] == "unverified"
    assert rt.index.get_by_id("seed-domor-design") is None
    # idempotent: applying again creates nothing
    assert onboard(c, "seed-agatha") == []
    assert next(x for x in c.get("/api/onboarding").json() if x["key"] == "seed-agatha")["exists"]


def test_onboarding_not_reapplied_after_deletion(client, dirs):
    c, rt = client
    onboard(c, "seed-agatha")
    rt.knowledge.trash("seed-agatha")
    rt2 = make_rt(dirs)
    assert rt2.index.get_by_id("seed-agatha") is None


def test_search_italian_and_prefix(client):
    c, _ = client
    onboard(c, "seed-formazione", "seed-agatha")
    r = c.get("/api/search", params={"q": "ingegneria informat"}).json()
    assert any(x["id"] == "seed-formazione" for x in r)
    assert "\u0002" in r[0]["snippet"]
    assert c.get("/api/search", params={"q": "lingue costruite"}).json()[0]["id"] == "seed-agatha"
    assert c.get("/api/search", params={"q": '"); DROP'}).status_code == 200


def test_create_update_history_and_persistence(client, dirs):
    c, rt = client
    doc = c.post("/api/documents", json={"title": "Progetto Ünicode è", "type": "project"}).json()
    assert doc["path"].startswith("04_PROJECTS/") and doc["status"] == "idea"
    assert "## Obiettivo" in doc["body"]
    fm = dict(doc["frontmatter"], status="active", tags=["test"])
    upd = c.put(f"/api/documents/{doc['id']}", json={
        "base_hash": doc["hash"], "frontmatter": fm, "body": doc["body"] + "\nNuovo testo zebra\n",
        "change_reason": "test"}).json()
    assert upd["status"] == "active"
    edits = [h for h in upd["history"] if h["action"] == "update"]
    assert len(edits) == 1 and edits[0]["reason"] == "test" and edits[0]["snapshot"]
    assert any(h["action"] == "create" for h in upd["history"])
    old = c.get("/api/history", params={"path": edits[0]["snapshot"]}).json()
    assert "zebra" not in old["body"]
    # restart: new runtime, fresh index rebuilt from Markdown
    os.remove(dirs[1] / "index.db")
    rt2 = make_rt(dirs)
    again = rt2.knowledge.get(doc["id"])
    assert again["status"] == "active" and "zebra" in again["body"]
    assert rt2.index.search("zebra")[0]["id"] == doc["id"]


def test_stale_edit_is_rejected_and_preserved(client, dirs):
    c, rt = client
    doc = c.post("/api/documents", json={"title": "Domor", "type": "project", "body": "testo\n"}).json()
    # the other computer changes the file (simulated external write)
    p = dirs[0] / doc["path"]
    p.write_text(p.read_text(encoding="utf-8") + "\nModifica dal portatile\n", encoding="utf-8")
    r = c.put(f"/api/documents/{doc['id']}", json={
        "base_hash": doc["hash"], "frontmatter": doc["frontmatter"], "body": "versione locale"})
    assert r.status_code == 409
    saved = dirs[0] / r.json()["saved_copy"]
    assert "versione locale" in saved.read_text(encoding="utf-8")
    assert "Modifica dal portatile" in p.read_text(encoding="utf-8")


def test_external_changes_and_sync_conflicts(dirs):
    rt = make_rt(dirs)
    vault = dirs[0]
    (vault / "12_INBOX/esterna.md").write_text("# Nota esterna\n\nscritta con un altro editor\n", encoding="utf-8")
    (vault / "12_INBOX/esterna.sync-conflict-20261209-101010-ABCDEF1.md").write_text("x", encoding="utf-8")
    (vault / "12_INBOX/rotta.md").write_text("---\nid: [unclosed\n---\ntext\n", encoding="utf-8")
    st = rt.index.scan()
    assert any("sync-conflict" in c["path"] for c in st["conflicts"])
    assert any(e["path"] == "12_INBOX/rotta.md" for e in st["errors"])
    assert rt.index.search("altro editor")
    os.remove(vault / "12_INBOX/esterna.md")
    rt.index.scan()
    assert not rt.index.search("altro editor")


def test_external_rename_keeps_identity(client, dirs):
    c, rt = client
    doc = c.post("/api/documents", json={"title": "Da rinominare", "type": "idea", "body": "corpo\n"}).json()
    src = dirs[0] / doc["path"]
    dst = src.with_name("nome-nuovo.md")
    os.replace(src, dst)
    # no scan in between: the API must still find it by id
    got = c.get(f"/api/documents/{doc['id']}").json()
    assert got["path"].endswith("nome-nuovo.md") and got["title"] == "Da rinominare"


def test_trash_moves_not_deletes(client, dirs):
    c, rt = client
    doc = c.post("/api/documents", json={"title": "Da eliminare", "type": "note"}).json()
    moved = c.delete(f"/api/documents/{doc['id']}").json()["moved_to"]
    assert (dirs[0] / moved).exists() and moved.startswith("00_SYSTEM/_trash/")
    assert c.get(f"/api/documents/{doc['id']}").status_code == 404


def test_path_traversal_rejected(client):
    c, _ = client
    r = c.post("/api/documents", json={"title": "x", "type": "note", "subfolder": "../../etc"})
    assert r.status_code == 400
    assert c.get("/api/history", params={"path": "../../etc/passwd"}).status_code == 404
    assert c.get("/api/assets", params={"path": "../../etc/passwd"}).status_code == 404
    assert c.get("/api/assets", params={"path": "99_ASSETS/../00_SYSTEM/SCHEMA.md"}).status_code == 404


def test_backlinks_deduplicated_and_clean_excerpt(client):
    c, rt = client
    onboard(c, "seed-chi-sono", "seed-agatha", "seed-interessi", "seed-formazione")
    doc = rt.knowledge.get("seed-agatha")
    paths = [b["path"] for b in doc["backlinks"]]
    assert paths and len(paths) == len(set(paths))
    chi = rt.index.get_by_id("seed-chi-sono")
    assert "[[" not in chi["excerpt"] and "seed-" not in chi["excerpt"]


def test_yaml_roundtrip_dates_unicode_and_unknown_fields(client, dirs):
    c, rt = client
    doc = c.post("/api/documents", json={
        "title": "Nota: «virgolette» & due punti", "type": "note", "tags": ["Àccento", "x"],
        "extra": {"campo_personale": {"a": 1}}}).json()
    raw = (dirs[0] / doc["path"]).read_text(encoding="utf-8")
    assert "\ncreated: 20" in raw  # unquoted date (Obsidian-friendly)
    assert "campo_personale" in raw
    # a field added by another tool survives an edit from the app
    (dirs[0] / doc["path"]).write_text(raw.replace("tags:", "external_tool: keep-me\ntags:"), encoding="utf-8")
    cur = c.get(f"/api/documents/{doc['id']}").json()
    assert cur["frontmatter"]["external_tool"] == "keep-me"
    upd = c.put(f"/api/documents/{doc['id']}", json={
        "base_hash": cur["hash"], "frontmatter": cur["frontmatter"], "body": "nuovo"}).json()
    assert upd["frontmatter"]["external_tool"] == "keep-me"
    assert upd["title"] == "Nota: «virgolette» & due punti"
