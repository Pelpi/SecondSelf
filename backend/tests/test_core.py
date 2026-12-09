import os
import time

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


@pytest.fixture
def client(dirs):
    rt = make_rt(dirs)
    return TestClient(create_app(rt)), rt


def test_vault_structure_and_seed(dirs):
    rt = make_rt(dirs)
    vault = dirs[0]
    for s in ("00_SYSTEM", "01_IDENTITY", "12_INBOX", "14_AI_CONTEXT", "99_ASSETS"):
        assert (vault / s).is_dir()
    assert (vault / "00_SYSTEM/_templates/project.md").exists()
    assert (vault / ".stignore").exists()
    agatha = rt.index.get_by_id("seed-agatha")
    assert agatha and agatha["status"] == "unknown" and agatha["confidence"] == "unverified"
    # state (index) is outside the vault
    assert not any(p.suffix == ".db" for p in vault.rglob("*"))


def test_seed_not_reapplied_after_deletion(dirs):
    rt = make_rt(dirs)
    rt.knowledge.trash("seed-agatha")
    rt2 = make_rt(dirs)
    assert rt2.index.get_by_id("seed-agatha") is None


def test_search_italian_and_prefix(client):
    c, _ = client
    r = c.get("/api/search", params={"q": "ingegneria informat"}).json()
    assert any(x["id"] == "seed-formazione" for x in r)
    assert "\u0002" in r[0]["snippet"]
    assert c.get("/api/search", params={"q": "lingue costruite"}).json()[0]["id"] == "seed-agatha"
    assert c.get("/api/search", params={"q": '"); DROP'}).status_code == 200


def test_create_update_history_and_persistence(client, dirs):
    c, rt = client
    doc = c.post("/api/documents", json={"title": "Progetto Ünicode è", "type": "project"}).json()
    assert doc["path"].startswith("04_PROJECTS/") and doc["status"] == "idea"
    assert "## Obiettivi" in doc["body"]
    fm = dict(doc["frontmatter"], status="active", tags=["test"])
    upd = c.put(f"/api/documents/{doc['id']}", json={
        "base_hash": doc["hash"], "frontmatter": fm, "body": doc["body"] + "\nNuovo testo zebra\n",
        "change_reason": "test"}).json()
    assert upd["status"] == "active"
    assert len(upd["history"]) == 1 and upd["history"][0]["reason"] == "test"
    old = c.get("/api/history", params={"path": upd["history"][0]["snapshot"]}).json()
    assert "zebra" not in old["body"]
    # restart: new runtime, fresh index rebuilt from Markdown
    os.remove(dirs[1] / "index.db")
    rt2 = make_rt(dirs)
    again = rt2.knowledge.get(doc["id"])
    assert again["status"] == "active" and "zebra" in again["body"]
    assert rt2.index.search("zebra")[0]["id"] == doc["id"]


def test_stale_edit_is_rejected_and_preserved(client, dirs):
    c, rt = client
    doc = c.get("/api/documents/seed-domor-design").json()
    # the other computer changes the file (simulated external write)
    p = dirs[0] / doc["path"]
    p.write_text(p.read_text(encoding="utf-8") + "\nModifica dal portatile\n", encoding="utf-8")
    r = c.put("/api/documents/seed-domor-design", json={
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


def test_trash_moves_not_deletes(client, dirs):
    c, rt = client
    moved = c.delete("/api/documents/seed-claude-code").json()["moved_to"]
    assert (dirs[0] / moved).exists()
    assert c.get("/api/documents/seed-claude-code").status_code == 404


def test_dashboard_and_capture(client):
    c, _ = client
    c.post("/api/inbox/capture", json={"text": "Idea veloce\ncon dettagli"})
    d = c.get("/api/dashboard").json()
    assert d["metrics"]["inbox"] == 1
    assert d["metrics"]["projects"] >= 4
    assert len(d["projects_to_review"]) >= 4
    assert d["recent_connections"]
    assert c.get("/api/status").json()["ai_mode"] == "local"


def test_path_traversal_rejected(client):
    c, _ = client
    r = c.post("/api/documents", json={"title": "x", "type": "note", "subfolder": "../../etc"})
    assert r.status_code == 400
    assert c.get("/api/history", params={"path": "../../etc/passwd"}).status_code == 404


def test_backlinks_deduplicated_and_clean_excerpt(dirs):
    rt = make_rt(dirs)
    doc = rt.knowledge.get("seed-agatha")
    paths = [b["path"] for b in doc["backlinks"]]
    assert len(paths) == len(set(paths))
    chi = rt.index.get_by_id("seed-chi-sono")
    assert "[[" not in chi["excerpt"] and "seed-" not in chi["excerpt"]
