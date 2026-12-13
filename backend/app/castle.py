"""THE LIVING CASTLE: buildings, floors, rooms and shelves over the one knowledge base.

The castle is a *representation* of the knowledge base, never a second one:

* the four original towers (cultura, lavoro, creativita, personale) keep their keys;
* new buildings (towers, houses, pavilions, libraries, laboratories…) are added by the
  user from the interface and saved in the vault, in ``00_SYSTEM/castle.json``, so they
  travel with the documents (Syncthing) and survive a rebuild of the index;
* a document belongs to a building through the frontmatter field it already had
  (``tower: <key>``) or through the building's own rules (categories and tags);
* inside a building, rooms and shelves are *computed* from category, tags, type and
  title every time they are read: nothing is copied, nothing is moved, and the shelves
  follow imports, edits, moves and archiving immediately;
* archiving or deleting a building never touches a document: its documents simply go
  back to the building their other metadata points to.

Every change to ``castle.json`` keeps the previous version in
``00_SYSTEM/_history/castle/``. Nothing here calls an AI model.
"""
from __future__ import annotations

import copy
import json
import math
import threading
import uuid
from datetime import datetime, timezone
from typing import Any, Iterable, Optional

from .storage import Vault, slugify
from .towers import TOWERS, _fold, _words, normalize_key

CASTLE_FILE = "00_SYSTEM/castle.json"
HISTORY = "00_SYSTEM/_history/castle"
HISTORY_KEEP = 30
SCHEMA = 1

BUILDING_TYPES = {
    "tower": "Torre", "house": "Casa", "pavilion": "Padiglione", "library": "Biblioteca",
    "lab": "Laboratorio", "custom": "Edificio",
}
STYLES = ("round", "square", "octagonal", "slender")
SIZES = {"small": 0.8, "medium": 1.0, "large": 1.25}
ROOM_KINDS = {
    "library": "Biblioteca", "reading": "Sala di lettura", "study": "Studio", "archive": "Archivio",
    "office": "Ufficio", "meeting": "Sala riunioni", "lab": "Laboratorio", "atelier": "Atelier",
    "gallery": "Spazio espositivo", "writing": "Sala di scrittura", "reflection": "Sala raccolta",
    "hall": "Sala",
}
ICONS = ("book", "briefcase", "palette", "key", "music", "flask", "globe", "camera", "languages",
         "users", "plane", "lightbulb", "heart", "code", "leaf", "star", "compass", "feather")
OBJECT_KINDS = ("book", "volume", "scroll", "painting", "ledger", "screen", "audio")
MAX_SHELVES = 8
LIVE = ("COALESCE(type,'') != 'system' AND archived = 0 "
        "AND (inbox_status IS NULL OR inbox_status = 'accepted')")


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _rules(categories=(), tags=(), types=(), keywords=()) -> dict:
    return {"categories": list(categories), "tags": list(tags), "types": list(types), "keywords": list(keywords)}


def _room(name, floor, kind, keywords=(), types=(), fallback=False, description="") -> dict:
    return {"id": slugify(name, 60), "name": name, "floor": floor, "kind": kind, "description": description,
            "rules": _rules(types=types, keywords=keywords), "fallback": fallback, "shelves": []}


# The four original towers. Their keys never change; rooms follow the brief and can be
# edited from the Architect's Workshop (the edited copy is then saved in castle.json).
SYSTEM: dict[str, dict] = {
    "cultura": {
        "building_type": "tower", "architecture_style": "round", "size": "large", "icon": "book",
        "primary_color": "#efe6d4", "secondary_color": "#d9774a", "accent_color": "#4f7fb8",
        "rooms": [
            _room("Grande Biblioteca", 0, "library", ("libr", "book", "saggi", "manual", "lettur", "enciclop"), fallback=True,
                  description="Il cuore della torre: tutto ciò che non ha ancora una sala propria."),
            _room("Archivio dei manoscritti", 0, "archive", ("appunt", "manoscritt", "note", "tesi", "bozz")),
            _room("Sala di Informatica", 1, "study", ("informatic", "algoritm", "programm", "computer", "codic", "dati")),
            _room("Sala delle Scienze e della Tecnologia", 1, "study", ("scienz", "scientif", "fisic", "chimic", "biolog", "tecnolog", "science")),
            _room("Sala di Matematica", 2, "study", ("matemat", "math", "algebr", "geometr", "analisi", "statist", "calcol")),
            _room("Sala di Ingegneria", 2, "study", ("ingegner", "elettron", "meccanic", "circuit", "engineering")),
            _room("Sala di Storia", 3, "reading", ("storia", "storic", "history", "medioev", "antich")),
            _room("Sala di Filosofia", 3, "reading", ("filosof", "etic", "logic", "metafisic", "philosophy")),
            _room("Sala di Letteratura", 4, "reading", ("letteratur", "romanz", "poesi", "narrativ", "literature")),
            _room("Sala della Ricerca e della Formazione", 4, "study",
                  ("ricerc", "research", "paper", "articol", "universit", "cors", "lezion", "esam", "formazion", "study", "course"),
                  types=("hypothesis",)),
        ],
    },
    "lavoro": {
        "building_type": "tower", "architecture_style": "square", "size": "large", "icon": "briefcase",
        "primary_color": "#d4a283", "secondary_color": "#a8643a", "accent_color": "#7a5236",
        "rooms": [
            _room("Uffici", 0, "office", ("aziend", "client", "business", "impres", "company", "commerc", "fornitor"), fallback=True,
                  description="Aziende, clienti e tutto il lavoro che non ha ancora una sala propria."),
            _room("Sala delle riunioni", 0, "meeting", ("riunion", "meeting", "preventiv", "offert", "contratt", "stakeholder", "verbal")),
            _room("Archivio dei progetti", 1, "archive", ("progett", "roadmap", "sprint", "milestone"), types=("project",)),
            _room("Laboratorio tecnico", 1, "lab", ("software", "codic", "api", "backend", "frontend", "devops", "deploy", "tecnic", "sviluppo", "documentazion")),
            _room("Sala delle competenze", 2, "study", ("competenz", "skill", "cv", "curricul", "carrier", "career", "portfolio", "certificaz"), types=("skill",)),
            _room("Sala delle idee imprenditoriali", 2, "meeting", ("startup", "imprenditor", "mercat", "business-plan", "monetizz", "prodott")),
        ],
    },
    "creativita": {
        "building_type": "tower", "architecture_style": "octagonal", "size": "large", "icon": "palette",
        "primary_color": "#f2cfa6", "secondary_color": "#e07a2f", "accent_color": "#c9486e",
        "rooms": [
            _room("Atelier", 0, "atelier", ("design", "grafic", "brand", "logo", "concept", "palette", "typograph", "font"), fallback=True,
                  description="Lo studio del progetto visivo e tutto ciò che è creativo ma non ha ancora una sala."),
            _room("Spazio espositivo", 0, "gallery", ("fotograf", "photo", "mostra", "arte", "artist", "galleri")),
            _room("Sala delle illustrazioni", 1, "atelier", ("illustr", "disegn", "sketch", "fumett", "anim", "acquerell")),
            _room("Laboratorio di modellazione", 1, "lab", ("3d", "modell", "blender", "stampa-3d", "stampa3d", "render", "sculpt")),
            _room("Sala di scrittura", 2, "writing", ("scrittur", "racconto", "romanz", "poesi", "worldbuild", "ambientazion", "personagg", "trama")),
            _room("Archivio creativo", 2, "archive", ("prompt", "midjourney", "esperiment", "creativ", "music", "musica", "video", "ispirazion"), types=("idea",)),
        ],
    },
    "personale": {
        "building_type": "tower", "architecture_style": "slender", "size": "medium", "icon": "key",
        "primary_color": "#cdbfe3", "secondary_color": "#8a72b8", "accent_color": "#d4ab62",
        "rooms": [
            _room("Studio personale", 0, "study", ("pensier", "interess", "preferen", "valori", "identit", "gust"),
                  types=("preference", "opinion", "belief", "fact"), fallback=True,
                  description="Lo studio privato: pensieri, interessi, preferenze."),
            _room("Sala delle riflessioni", 0, "reflection", ("diari", "riflession", "journal", "emozion", "mood", "umore", "sogn")),
            _room("Archivio degli eventi", 1, "archive", ("event", "esperienz", "viagg", "ricord", "timeline"), types=("event", "experience")),
            _room("Sala degli obiettivi", 1, "study", ("obiettiv", "goal", "decision", "abitudin", "habit", "crescit", "propositi"), types=("goal", "decision")),
            _room("Biblioteca personale", 2, "library", ("relazion", "famigli", "amic", "person", "salut", "benessere", "sport", "allenament"), types=("person",)),
        ],
    },
}
# The four towers stand at the corners of the curtain wall (see the 3D scene).
SYSTEM_PLACES = {"cultura": (-3.7, -3.7), "lavoro": (3.7, -3.7), "creativita": (3.7, 3.7), "personale": (-3.7, 3.7)}

# The river crossing the diorama (same polyline as the 3D scene): no building in it.
RIVER = [(-26, 5), (-16, 8.5), (-8, 11.5), (0, 12), (7, 10.5), (14, 12.5), (22, 17), (30, 19)]
FOOTPRINT = {"tower": 1.6, "house": 1.15, "pavilion": 1.45, "library": 1.85, "lab": 1.45, "custom": 1.5}
ISLAND = 23.0           # buildings stay inside this radius
PLATEAU = 9.0           # and outside the castle plateau


def river_z(x: float) -> float:
    for (x1, z1), (x2, z2) in zip(RIVER, RIVER[1:]):
        if x1 <= x <= x2:
            return z1 + (x - x1) / (x2 - x1) * (z2 - z1)
    return 99.0


def _place_ok(x: float, z: float) -> bool:
    r = math.hypot(x, z)
    if r < PLATEAU or r > ISLAND:
        return False
    if abs(z - river_z(x)) < 3.3:                 # the river and its banks
        return False
    if abs(x) < 2.6 and z > 4:                    # the road and the bridge
        return False
    return True


class CastleError(ValueError):
    """A request the castle cannot satisfy; the message is shown to the user."""


class Castle:
    def __init__(self, vault: Vault, index):
        self.vault = vault
        self.index = index
        self.lock = threading.RLock()
        self._data: Optional[dict] = None
        self._mtime: Optional[int] = None
        self.on_change = []                      # callbacks after a structural change

    # -- persistence ----------------------------------------------------------------
    def _defaults(self) -> dict:
        out = []
        for order, (key, d) in enumerate(SYSTEM.items()):
            t = TOWERS[key]
            x, z = SYSTEM_PLACES[key]
            out.append({
                "id": key, "slug": key, "name": t["label"], "description": t["description"],
                "is_system": True, "private": bool(t["private"]), "order": order,
                "position": {"x": x, "z": z}, "archive_status": "active", "ai_assign": True,
                "rules": _rules(), "relations": [], "content_types": [],
                "created_at": None, "updated_at": None,
                **copy.deepcopy(d),
            })
        return {"schema": SCHEMA, "structures": out}

    def _path(self):
        return self.vault.abs(CASTLE_FILE)

    def data(self) -> dict:
        """The castle, reloaded when castle.json changes on disk (e.g. synced from another device)."""
        with self.lock:
            p = self._path()
            try:
                mtime = p.stat().st_mtime_ns
            except OSError:
                mtime = None
            if self._data is None or mtime != self._mtime:
                self._data = self._load(p) if mtime is not None else self._defaults()
                self._mtime = mtime
                self._sync_index()
            return self._data

    def _load(self, p) -> dict:
        base = self._defaults()
        try:
            stored = json.loads(p.read_text(encoding="utf-8"))
            items = stored.get("structures") or []
        except (OSError, ValueError):
            return base               # unreadable file: keep defaults, never overwrite it silently
        by_slug = {s["slug"]: s for s in items if isinstance(s, dict) and s.get("slug")}
        out = []
        for d in base["structures"]:                  # system towers: stored edits over defaults
            s = by_slug.pop(d["slug"], None)
            if s:
                merged = {**d, **s, "is_system": True, "archive_status": "active", "slug": d["slug"], "id": d["id"]}
                merged["position"] = d["position"]
                out.append(merged)
            else:
                out.append(d)
        out.extend(self._normalize(s) for s in by_slug.values())
        return {"schema": SCHEMA, "structures": out}

    @staticmethod
    def _normalize(s: dict) -> dict:
        s.setdefault("rules", _rules())
        for k in ("categories", "tags", "types", "keywords"):
            s["rules"].setdefault(k, [])
        s.setdefault("rooms", [])
        s.setdefault("relations", [])
        s.setdefault("content_types", [])
        s.setdefault("archive_status", "active")
        s.setdefault("is_system", False)
        s.setdefault("private", False)
        s.setdefault("ai_assign", False)
        return s

    def _save(self, data: dict, reason: str) -> None:
        """Write castle.json atomically, keeping the previous version in the history."""
        with self.lock:
            p = self._path()
            if p.exists():
                stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
                self.vault.write_atomic(f"{HISTORY}/{stamp}.json", p.read_text(encoding="utf-8"))
                old = sorted(self.vault.abs(HISTORY).glob("*.json"))
                for f in old[:-HISTORY_KEEP]:
                    f.unlink(missing_ok=True)
            payload = {"schema": SCHEMA, "updated_at": _now(), "reason": reason,
                       "structures": data["structures"]}
            self.vault.write_atomic(CASTLE_FILE, json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
            self._data = data
            self._mtime = p.stat().st_mtime_ns
            self._sync_index()
            for cb in self.on_change:
                cb()

    # -- rules used by the indexer ---------------------------------------------------------
    def rules(self) -> dict:
        """What the indexer needs to assign a document to a building."""
        d = self._data if self._data is not None else self.data()
        active = [s for s in d["structures"] if s["archive_status"] == "active"]
        custom = []
        for s in active:
            if s["is_system"]:
                continue
            cats = {_fold(c).strip() for c in s["rules"].get("categories", []) if str(c).strip()}
            tags = {_fold(t).strip().lstrip("#") for t in s["rules"].get("tags", []) if str(t).strip()}
            if cats or tags:
                custom.append((s["slug"], cats, tags))
        return {"slugs": {s["slug"] for s in active}, "custom": custom}

    def signature(self) -> str:
        r = self.rules()
        return json.dumps([sorted(r["slugs"]), [(a, sorted(b), sorted(c)) for a, b, c in r["custom"]]])

    def _sync_index(self) -> None:
        if self.index is not None and hasattr(self.index, "retower"):
            self.index.retower(self.signature())

    # -- reading ----------------------------------------------------------------------------
    def structures(self, include_archived: bool = False) -> list[dict]:
        d = self.data()
        items = [s for s in d["structures"] if include_archived or s["archive_status"] == "active"]
        return sorted(items, key=lambda s: (not s["is_system"], s.get("order", 0), s["name"]))

    def get(self, slug: str) -> dict:
        key = normalize_key(slug) or slug
        for s in self.data()["structures"]:
            if s["slug"] == key:
                return s
        raise KeyError(slug)

    def private_slugs(self) -> set[str]:
        return {s["slug"] for s in self.data()["structures"] if s.get("private")}

    def counts(self) -> dict[str, dict]:
        rows = self.index._rows(f"SELECT tower, count(*) AS n, max(COALESCE(updated, created, '')) AS last "
                                f"FROM documents WHERE {LIVE} GROUP BY tower")
        return {r["tower"]: r for r in rows}

    def summary(self, include_archived: bool = True) -> dict:
        counts = self.counts()
        out = []
        for s in self.structures(include_archived):
            c = counts.get(s["slug"], {})
            out.append({**self.public(s), "count": c.get("n", 0), "last": c.get("last") or None})
        unplaced = sum(r["n"] for k, r in counts.items() if k not in {s["slug"] for s in out})
        return {"structures": out, "types": BUILDING_TYPES, "room_kinds": ROOM_KINDS, "icons": ICONS,
                "styles": STYLES, "sizes": list(SIZES), "unplaced": unplaced}

    @staticmethod
    def public(s: dict) -> dict:
        floors = 1 + max((r.get("floor", 0) for r in s.get("rooms", [])), default=0)
        return {**s, "floors": floors, "type_label": BUILDING_TYPES.get(s["building_type"], "Edificio")}

    # -- documents inside a building ----------------------------------------------------------
    def _docs(self, slug: str) -> list[dict]:
        rows = self.index._rows(
            f"SELECT id, path, title, type, category, tags, excerpt, created, updated, event_date, word_count, "
            f"favorite, confidence, source, frontmatter FROM documents WHERE tower = ? AND {LIVE} "
            f"ORDER BY COALESCE(updated, created, '') DESC, title", (slug,))
        for r in rows:
            if isinstance(r["tags"], str):
                r["tags"] = json.loads(r["tags"] or "[]")
            fm = r.pop("frontmatter") or {}
            if isinstance(fm, str):
                fm = json.loads(fm or "{}")
            r["room"] = fm.get("room")
            r["shelf"] = fm.get("shelf")
            r["object"] = self.object_kind(r, fm)
        return rows

    @staticmethod
    def object_kind(r: dict, fm: dict) -> str:
        """The physical form of a document on the shelf, from its real nature."""
        media = fm.get("media") if isinstance(fm.get("media"), dict) else {}
        kind = str(media.get("kind") or "").lower()
        if kind in ("image", "svg"):
            return "painting"
        if kind == "video":
            return "screen"
        if kind == "audio":
            return "audio"
        name = str(fm.get("original_filename") or fm.get("original_path") or "").lower()
        if name.endswith((".csv", ".tsv", ".xlsx", ".xls", ".ods", ".json", ".jsonl")):
            return "ledger"
        t = r.get("type") or ""
        words = r.get("word_count") or 0
        if t in ("project",) or words > 3000:
            return "volume"
        if t in ("note", "capture", "fact", "idea", "opinion", "preference", "belief") or words < 120:
            return "scroll"
        return "book"

    @staticmethod
    def _score(rules: dict, doc: dict) -> int:
        score = 0
        cat = _fold(doc.get("category") or "").strip()
        tags = {_fold(t).strip() for t in doc.get("tags") or []}
        if cat and cat in {_fold(c).strip() for c in rules.get("categories", [])}:
            score += 6
        if tags & {_fold(t).strip().lstrip("#") for t in rules.get("tags", [])}:
            score += 5
        if doc.get("type") and doc["type"] in rules.get("types", []):
            score += 4
        stems = [_fold(k).strip() for k in rules.get("keywords", []) if str(k).strip()]
        if stems:
            def hits(parts: Iterable[Any]) -> int:
                n = 0
                for w in _words(parts):
                    if any(w.startswith(s) if len(s) > 3 else w == s for s in stems):
                        n += 1
                return n
            score += 3 * hits([doc.get("category")]) + 2 * hits(doc.get("tags") or []) + hits([doc.get("title")])
        return score

    def _assign_rooms(self, s: dict, docs: list[dict]) -> dict[str, list[dict]]:
        rooms = s.get("rooms") or []
        out: dict[str, list[dict]] = {r["id"]: [] for r in rooms}
        if not rooms:
            return out
        by_id = {r["id"]: r for r in rooms}
        by_name = {_fold(r["name"]): r["id"] for r in rooms}
        fallback = next((r["id"] for r in rooms if r.get("fallback")), rooms[0]["id"])
        for d in docs:
            explicit = d.get("room")
            rid = None
            if explicit:
                rid = explicit if explicit in by_id else by_name.get(_fold(str(explicit)))
            if rid:
                d["room_origin"] = "explicit"
            else:
                best, best_score = None, 0
                for r in rooms:
                    sc = self._score(r.get("rules") or {}, d)
                    if sc > best_score:
                        best, best_score = r["id"], sc
                rid = best or fallback
                d["room_origin"] = "rules" if best else "fallback"
            out[rid].append(d)
        return out

    def _shelves(self, room: dict, docs: list[dict]) -> list[dict]:
        """Shelves: the room's own shelves (rules), then automatic ones by category, tag or type."""
        groups: dict[str, dict] = {}

        def add(key: str, name: str, origin: str, d: dict):
            g = groups.setdefault(key, {"id": key, "name": name, "origin": origin, "items": []})
            g["items"].append(d)

        defined = room.get("shelves") or []
        for d in docs:
            placed = False
            if d.get("shelf"):
                sid = slugify(str(d["shelf"]), 60)
                add(sid, str(d["shelf"]), "explicit", d)
                continue
            best, best_score = None, 0
            for sh in defined:
                sc = self._score(sh.get("rules") or {}, d)
                if sc > best_score:
                    best, best_score = sh, sc
            if best:
                add(best["id"], best["name"], "rules", d)
                placed = True
            if placed:
                continue
            if d.get("category"):
                name = str(d["category"]).strip()
                add("c-" + slugify(name, 50), name[:1].upper() + name[1:], "category", d)
            elif d.get("tags"):
                name = str(d["tags"][0]).strip().lstrip("#")
                add("t-" + slugify(name, 50), name[:1].upper() + name[1:], "tag", d)
            else:
                add("varie", "Senza categoria", "none", d)
        for sh in defined:                                  # defined shelves exist even when empty
            groups.setdefault(sh["id"], {"id": sh["id"], "name": sh["name"], "origin": "rules", "items": []})
        ordered = sorted(groups.values(), key=lambda g: (g["origin"] not in ("rules", "explicit"), -len(g["items"]), g["name"]))
        if len(ordered) > MAX_SHELVES:                      # small groups share one shelf
            keep, rest = ordered[:MAX_SHELVES - 1], ordered[MAX_SHELVES - 1:]
            misc = {"id": "miscellanea", "name": "Miscellanea", "origin": "aggregate",
                    "items": [d for g in rest for d in g["items"]], "groups": [g["name"] for g in rest]}
            ordered = keep + [misc]
        return ordered

    def layout(self, slug: str) -> dict:
        """A building with its floors, rooms and shelves (counts only, no document list)."""
        s = self.get(slug)
        docs = self._docs(s["slug"])
        assigned = self._assign_rooms(s, docs)
        rooms = []
        for r in s.get("rooms") or []:
            items = assigned.get(r["id"], [])
            shelves = self._shelves(r, items)
            rooms.append({**r, "count": len(items),
                          "unsorted": sum(1 for d in items if d.get("room_origin") == "fallback"),
                          "shelves": [{"id": g["id"], "name": g["name"], "origin": g["origin"], "count": len(g["items"]),
                                       "groups": g.get("groups")} for g in shelves]})
        floors: dict[int, list] = {}
        for r in rooms:
            floors.setdefault(int(r.get("floor", 0)), []).append(r)
        return {**self.public(s), "count": len(docs),
                "floors": [{"floor": f, "name": floor_name(f), "rooms": floors[f]} for f in sorted(floors)]}

    def room(self, slug: str, room_id: str, per_shelf: int = 40, shelf: Optional[str] = None, offset: int = 0) -> dict:
        """One room with its shelves and the documents on them (paged per shelf)."""
        s = self.get(slug)
        room = next((r for r in s.get("rooms") or [] if r["id"] == room_id), None)
        if not room:
            raise KeyError(room_id)
        items = self._assign_rooms(s, self._docs(s["slug"])).get(room_id, [])
        shelves = []
        for g in self._shelves(room, items):
            start = offset if shelf == g["id"] else 0
            shelves.append({"id": g["id"], "name": g["name"], "origin": g["origin"], "count": len(g["items"]),
                            "groups": g.get("groups"), "offset": start,
                            "items": [_item(d) for d in g["items"][start:start + per_shelf]]})
        return {"structure": {k: s[k] for k in ("slug", "name", "building_type", "primary_color", "secondary_color",
                                                  "accent_color", "icon", "private", "is_system")},
                "room": {k: room.get(k) for k in ("id", "name", "floor", "kind", "description", "fallback")},
                "floor_name": floor_name(int(room.get("floor", 0))),
                "count": len(items), "shelves": shelves,
                "neighbours": [{"id": r["id"], "name": r["name"], "floor": r.get("floor", 0)}
                               for r in s.get("rooms") or []]}

    def locate(self, doc_id: str) -> Optional[dict]:
        row = self.index._rows("SELECT tower FROM documents WHERE id = ? LIMIT 1", (doc_id,))
        if not row or not row[0]["tower"]:
            return None
        try:
            s = self.get(row[0]["tower"])
        except KeyError:
            return None
        docs = self._docs(s["slug"])
        assigned = self._assign_rooms(s, docs)
        for r in s.get("rooms") or []:
            items = assigned.get(r["id"], [])
            if any(d["id"] == doc_id for d in items):
                for g in self._shelves(r, items):
                    if any(d["id"] == doc_id for d in g["items"]):
                        return {"structure": s["slug"], "structure_name": s["name"], "room": r["id"],
                                "room_name": r["name"], "floor": r.get("floor", 0), "shelf": g["id"], "shelf_name": g["name"]}
        return {"structure": s["slug"], "structure_name": s["name"], "room": None, "room_name": None,
                "floor": None, "shelf": None, "shelf_name": None}

    def locate_many(self, doc_ids: Iterable[str]) -> dict[str, dict]:
        """Where each document stands (building → floor → room → shelf), computed once per building."""
        ids = list(dict.fromkeys(doc_ids))
        if not ids:
            return {}
        rows = self.index._rows(f"SELECT id, tower FROM documents WHERE id IN ({','.join('?' * len(ids))})", tuple(ids))
        want: dict[str, set] = {}
        for r in rows:
            if r["tower"]:
                want.setdefault(r["tower"], set()).add(r["id"])
        out: dict[str, dict] = {}
        for slug, wanted in want.items():
            try:
                s = self.get(slug)
            except KeyError:
                continue
            assigned = self._assign_rooms(s, self._docs(s["slug"]))
            for r in s.get("rooms") or []:
                items = assigned.get(r["id"], [])
                if not any(d["id"] in wanted for d in items):
                    continue
                for g in self._shelves(r, items):
                    for d in g["items"]:
                        if d["id"] in wanted:
                            out[d["id"]] = {"structure": s["slug"], "structure_name": s["name"], "room": r["id"],
                                            "room_name": r["name"], "floor": r.get("floor", 0),
                                            "floor_name": floor_name(r.get("floor", 0)),
                                            "shelf": g["id"], "shelf_name": g["name"]}
        return out

    def find(self, q: str, limit: int = 12) -> list[dict]:
        """Places of the castle whose names match the words of `q` (buildings, rooms, shelves)."""
        words = [w for w in _words([q]) if len(w) > 2 and w not in _STOP]
        if not words:
            return []
        out = []

        def score(text: str) -> int:
            ws = _words([text])
            return sum(1 for w in words if any(x.startswith(w[:max(4, len(w) - 2)]) or (len(x) >= 4 and w.startswith(x))
                                               for x in ws))

        for s in self.structures():
            sc = score(f"{s['name']} {s.get('description', '')}")
            if sc:
                out.append({"kind": "structure", "score": sc + 1, "structure": s["slug"], "name": s["name"],
                            "path": [s["name"]]})
            for r in s.get("rooms") or []:
                rs = score(f"{r['name']} {r.get('description', '')} {' '.join(r.get('rules', {}).get('keywords', []))}")
                if rs:
                    out.append({"kind": "room", "score": rs + 1, "structure": s["slug"], "room": r["id"],
                                "name": r["name"], "path": [s["name"], floor_name(r.get("floor", 0)), r["name"]]})
            for f in self.layout(s["slug"])["floors"]:
                for r in f["rooms"]:
                    for sh in r["shelves"]:
                        ss = score(sh["name"])
                        if ss:
                            out.append({"kind": "shelf", "score": ss, "structure": s["slug"], "room": r["id"],
                                        "shelf": sh["id"], "name": sh["name"], "count": sh["count"],
                                        "path": [s["name"], f["name"], r["name"], sh["name"]]})
        out.sort(key=lambda p: (-p["score"], {"room": 0, "shelf": 1, "structure": 2}[p["kind"]]))
        return out[:limit]

    def map_text(self, include_private: bool = True, max_chars: int = 1800) -> str:
        """A compact description of the castle for Callimaco: names and counts, never content.
        Kept short so that it fits a small context window next to the sources."""
        lines: list[str] = []
        for s in self.structures():
            if s.get("private") and not include_private:
                continue
            lay = self.layout(s["slug"])
            rooms = "; ".join(f"{r['name']} ({f['name'].lower()}, {r['count']}"
                              + (f", {r['unsorted']} da ordinare" if r.get("unsorted") else "") + ")"
                              for f in lay["floors"] for r in f["rooms"])
            lines.append(f"- {s['name']} [{BUILDING_TYPES.get(s['building_type'], 'Edificio')}, {lay['count']} documenti]: {rooms}")
        text = "\n".join(lines)
        return text if len(text) <= max_chars else text[:max_chars].rsplit("\n", 1)[0] + "\n- …"

    # -- suggestions (deterministic, always to be approved) ---------------------------------------
    def suggestions(self) -> list[dict]:
        out = []
        for s in self.structures():
            lay = self.layout(s["slug"])
            rooms = [r for f in lay["floors"] for r in f["rooms"]]
            for r in rooms:
                if r["count"] >= 120:
                    top = [sh["name"] for sh in r["shelves"] if sh["origin"] in ("category", "tag")][:3]
                    out.append({"kind": "split", "structure": s["slug"], "room": r["id"],
                                "title": f"«{r['name']}» è molto piena ({r['count']} documenti)",
                                "detail": "Potresti dividerla: " + (", ".join(top) if top else "per categoria") + ".",
                                "proposal": {"rooms": [{"name": n, "keywords": [_fold(n)[:8]]} for n in top]}})
                if r.get("fallback") and r["unsorted"] >= 12:
                    cats = [sh for sh in r["shelves"] if sh["origin"] in ("category", "tag") and sh["count"] >= 5][:3]
                    for sh in cats:
                        out.append({"kind": "new_room", "structure": s["slug"], "room": r["id"],
                                    "title": f"Una sala per «{sh['name']}» in {s['name']}",
                                    "detail": f"{sh['count']} documenti di «{sh['name']}» sono ancora in {r['name']}.",
                                    "proposal": {"rooms": [{"name": f"Sala {sh['name']}", "keywords": [_fold(sh['name'])[:10]]}]}})
            for a in rooms:
                for b in rooms:
                    if a["id"] >= b["id"] or not a["count"] or not b["count"]:
                        continue
                    na = {sh["name"] for sh in a["shelves"] if sh["origin"] == "category"}
                    nb = {sh["name"] for sh in b["shelves"] if sh["origin"] == "category"}
                    if len(na) >= 2 and len(na & nb) / max(1, len(na | nb)) >= 0.6:
                        out.append({"kind": "merge", "structure": s["slug"], "room": a["id"], "other": b["id"],
                                    "title": f"«{a['name']}» e «{b['name']}» contengono materiale simile",
                                    "detail": "Hanno quasi le stesse categorie: potresti unirle."})
        # categories that grew outside of any building of their own: a new building?
        rows = self.index._rows(f"SELECT category, count(*) AS n FROM documents WHERE {LIVE} AND category IS NOT NULL "
                                f"GROUP BY lower(category) HAVING n >= 15 ORDER BY n DESC LIMIT 10")
        names = {_fold(s["name"]) for s in self.structures(True)}
        for r in rows:
            c = str(r["category"]).strip()
            if not any(_fold(c) in n for n in names):
                out.append({"kind": "new_structure", "title": f"Una nuova sezione per «{c}»?",
                            "detail": f"{r['n']} documenti hanno la categoria «{c}»: potresti costruire un edificio dedicato.",
                            "proposal": {"name": f"Casa di {c[:1].upper() + c[1:]}", "categories": [c]}})
        return out[:30]

    # -- import suggestion for custom buildings ----------------------------------------------------
    def suggest_structure(self, filename: str, text: str, tags: Iterable[str] = (), category: str = "") -> Optional[dict]:
        """A custom building whose rules or name fit a file better than the towers, if any."""
        best, best_score = None, 0
        for s in self.structures():
            if s["is_system"] or not s.get("ai_assign", True):
                continue
            kw = list(s["rules"].get("keywords", [])) + [w for w in _words([s["name"]]) if len(w) > 3 and w not in _STOP]
            for r in s.get("rooms") or []:
                kw += r.get("rules", {}).get("keywords", [])
            rules = {**s["rules"], "keywords": kw}
            sc = self._score(rules, {"category": category, "tags": list(tags), "title": f"{filename} {text[:2000]}"})
            if sc > best_score:
                best, best_score = s, sc
        if best and best_score >= 2:
            return {"tower": best["slug"], "origin": "rules",
                    "reason": f"Parole del file corrispondono alle regole di «{best['name']}».", "score": best_score}
        return None

    # -- changes -------------------------------------------------------------------------------
    def _mutable(self) -> dict:
        return copy.deepcopy(self.data())

    def _clean_rooms(self, rooms: list[dict]) -> list[dict]:
        out, seen = [], set()
        for i, r in enumerate(rooms or []):
            name = str(r.get("name") or "").strip()[:80]
            if not name:
                continue
            rid = str(r.get("id") or "").strip() or slugify(name, 60)
            base, n = rid, 2
            while rid in seen:
                rid, n = f"{base}-{n}", n + 1
            seen.add(rid)
            kind = r.get("kind") if r.get("kind") in ROOM_KINDS else "hall"
            rules = r.get("rules") or {}
            shelves = []
            for sh in r.get("shelves") or []:
                sn = str(sh.get("name") or "").strip()[:60]
                if sn:
                    shelves.append({"id": str(sh.get("id") or "") or slugify(sn, 60), "name": sn,
                                    "rules": _clean_rules(sh.get("rules") or {})})
            out.append({"id": rid, "name": name, "floor": max(0, min(int(r.get("floor") or 0), 9)), "kind": kind,
                        "description": str(r.get("description") or "")[:300],
                        "rules": _clean_rules(rules), "fallback": bool(r.get("fallback")), "shelves": shelves})
        if out and not any(r["fallback"] for r in out):
            out[0]["fallback"] = True
        return out

    def _apply_fields(self, s: dict, p: dict, creating: bool) -> None:
        if "name" in p:
            name = str(p.get("name") or "").strip()
            if not name:
                raise CastleError("Il nome è obbligatorio.")
            s["name"] = name[:80]
        if "description" in p:
            s["description"] = str(p.get("description") or "")[:500]
        if "building_type" in p and not s.get("is_system"):
            if p["building_type"] not in BUILDING_TYPES:
                raise CastleError("Tipologia di edificio sconosciuta.")
            s["building_type"] = p["building_type"]
        for k in ("primary_color", "secondary_color", "accent_color"):
            if k in p and p[k]:
                v = str(p[k]).strip()
                if not (len(v) == 7 and v.startswith("#") and all(c in "0123456789abcdefABCDEF" for c in v[1:])):
                    raise CastleError("I colori vanno indicati come #rrggbb.")
                s[k] = v.lower()
        if "icon" in p and p["icon"]:
            s["icon"] = p["icon"] if p["icon"] in ICONS else "star"
        if "architecture_style" in p and p["architecture_style"]:
            s["architecture_style"] = p["architecture_style"] if p["architecture_style"] in STYLES else "round"
        if "size" in p and p["size"]:
            s["size"] = p["size"] if p["size"] in SIZES else "medium"
        if "private" in p and not s.get("is_system"):
            s["private"] = bool(p["private"])
        if "ai_assign" in p:
            s["ai_assign"] = bool(p["ai_assign"])
        if "rules" in p:
            s["rules"] = _clean_rules(p.get("rules") or {})
        if "relations" in p:
            s["relations"] = [str(x) for x in (p.get("relations") or []) if str(x).strip()][:20]
        if "content_types" in p:
            s["content_types"] = [x for x in (p.get("content_types") or []) if x in OBJECT_KINDS]
        if "rooms" in p:
            rooms = self._clean_rooms(p.get("rooms") or [])
            if not rooms:
                raise CastleError("Un edificio ha almeno una stanza.")
            s["rooms"] = rooms
        if "order" in p and p["order"] is not None:
            s["order"] = int(p["order"])

    def create(self, p: dict) -> dict:
        with self.lock:
            d = self._mutable()
            name = str(p.get("name") or "").strip()
            if not name:
                raise CastleError("Il nome è obbligatorio.")
            taken = {s["slug"] for s in d["structures"]} | set(TOWERS)
            base = slugify(name, 50) or "edificio"
            slug, n = base, 2
            while slug in taken or normalize_key(slug):
                slug, n = f"{base}-{n}", n + 1
            btype = p.get("building_type") if p.get("building_type") in BUILDING_TYPES else "house"
            s = self._normalize({
                "id": uuid.uuid4().hex, "slug": slug, "name": name, "building_type": btype,
                "description": "", "primary_color": "#e9dcc6", "secondary_color": "#d9774a", "accent_color": "#6f8fb8",
                "icon": "star", "architecture_style": "round" if btype == "tower" else "square", "size": "medium",
                "is_system": False, "private": False, "ai_assign": True, "order": 100 + len(d["structures"]),
                "created_at": _now(), "updated_at": _now(), "archive_status": "active",
            })
            rooms = p.get("rooms")
            if not rooms:
                floors = max(1, min(int(p.get("floors") or 1), 6))
                per = max(1, min(int(p.get("rooms_per_floor") or 1), 6))
                names = [str(x).strip() for x in (p.get("room_names") or []) if str(x).strip()]
                rooms = []
                for f in range(floors):
                    for i in range(per):
                        k = f * per + i
                        nm = names[k] if k < len(names) else (f"{BUILDING_TYPES[btype]}: sala principale" if k == 0 else f"Sala {k + 1}")
                        rooms.append({"name": nm, "floor": f, "kind": "library" if k == 0 else "hall", "fallback": k == 0})
            self._apply_fields(s, {**p, "rooms": rooms}, creating=True)
            if p.get("position"):
                x, z = float(p["position"].get("x", 0)), float(p["position"].get("z", 0))
                if not self._free(d, x, z, s, None):
                    raise CastleError("In quel punto non c'è spazio libero.")
                s["position"] = {"x": round(x, 2), "z": round(z, 2)}
            else:
                s["position"] = self._find_spot(d, s)
            d["structures"].append(s)
            self._save(d, f"costruito {name}")
            return self.public(s)

    def update(self, slug: str, p: dict) -> dict:
        with self.lock:
            d = self._mutable()
            s = next((x for x in d["structures"] if x["slug"] == (normalize_key(slug) or slug)), None)
            if not s:
                raise KeyError(slug)
            self._apply_fields(s, p, creating=False)
            s["updated_at"] = _now()
            self._save(d, f"modificato {s['name']}")
            return self.public(s)

    def set_status(self, slug: str, status: str) -> dict:
        with self.lock:
            d = self._mutable()
            s = next((x for x in d["structures"] if x["slug"] == slug), None)
            if not s:
                raise KeyError(slug)
            if s["is_system"]:
                raise CastleError("Le quattro torri originarie sono protette: non si possono archiviare.")
            if status == "active":
                others = [x for x in d["structures"] if x is not s]
                if not self._free({"structures": others}, s["position"]["x"], s["position"]["z"], s, None):
                    s["position"] = self._find_spot({"structures": others}, s)
            s["archive_status"] = status
            s["updated_at"] = _now()
            self._save(d, f"{'archiviato' if status == 'archived' else 'ripristinato'} {s['name']}")
            return self.public(s)

    def delete(self, slug: str) -> None:
        """Remove an archived custom building from the castle. Documents are never touched."""
        with self.lock:
            d = self._mutable()
            s = next((x for x in d["structures"] if x["slug"] == slug), None)
            if not s:
                raise KeyError(slug)
            if s["is_system"]:
                raise CastleError("Le quattro torri originarie sono protette.")
            if s["archive_status"] != "archived":
                raise CastleError("Archivia l'edificio prima di eliminarlo definitivamente.")
            d["structures"] = [x for x in d["structures"] if x is not s]
            self._save(d, f"eliminato {s['name']} (i documenti restano)")

    def move(self, slug: str, x: Optional[float] = None, z: Optional[float] = None, auto: bool = False) -> dict:
        with self.lock:
            d = self._mutable()
            s = next((x_ for x_ in d["structures"] if x_["slug"] == slug), None)
            if not s:
                raise KeyError(slug)
            if s["is_system"]:
                raise CastleError("Le quattro torri sono parte delle mura del castello e non si spostano.")
            others = {"structures": [o for o in d["structures"] if o is not s]}
            if auto:
                s["position"] = self._find_spot(others, s)
            else:
                if x is None or z is None or not self._free(others, x, z, s, None):
                    raise CastleError("In quel punto non c'è spazio: sovrapporrebbe un altro edificio, il fiume o la strada.")
                s["position"] = {"x": round(float(x), 2), "z": round(float(z), 2)}
            s["updated_at"] = _now()
            self._save(d, f"spostato {s['name']}")
            return self.public(s)

    # -- placement -------------------------------------------------------------------------------
    @staticmethod
    def _radius(s: dict) -> float:
        return FOOTPRINT.get(s.get("building_type", "custom"), 1.5) * SIZES.get(s.get("size", "medium"), 1.0)

    def _free(self, d: dict, x: float, z: float, s: dict, _ignore) -> bool:
        if not _place_ok(x, z):
            return False
        r = self._radius(s)
        for o in d["structures"]:
            if o.get("archive_status") != "active" or o.get("is_system"):
                continue
            ox, oz = o["position"]["x"], o["position"]["z"]
            if math.hypot(x - ox, z - oz) < r + self._radius(o) + 0.9:
                return False
        return True

    def _find_spot(self, d: dict, s: dict) -> dict:
        """The first free place, in an orderly way: towers spread on the inner ring,
        houses grouped in small quarters near other houses."""
        houses = [o for o in d["structures"] if o.get("archive_status") == "active" and not o.get("is_system")
                  and o["building_type"] in ("house", "pavilion")]
        towers = [o for o in d["structures"] if o.get("archive_status") == "active" and not o.get("is_system")
                  and o["building_type"] not in ("house", "pavilion")]
        small = s["building_type"] in ("house", "pavilion")
        cands = []
        step = 1.25
        n = int(ISLAND / step) + 1
        for i in range(-n, n + 1):
            for j in range(-n, n + 1):
                x, z = i * step, j * step
                if not self._free(d, x, z, s, None):
                    continue
                r = math.hypot(x, z)
                # seen from the default camera (from +x, +z): a building right in front of the
                # castle would hide it and one right behind it would be hidden, so the sides
                # of the view come first
                lateral = abs(x * 0.78 - z * 0.62)
                hidden = 0.0 if lateral > 8.5 else 4.0
                if small and houses:
                    cost = min(math.hypot(x - o["position"]["x"], z - o["position"]["z"]) for o in houses) + hidden
                elif small:
                    cost = abs(r - 13.5) + hidden
                else:
                    near = min((math.hypot(x - o["position"]["x"], z - o["position"]["z"]) for o in towers), default=99)
                    cost = abs(r - 11.5) + (6.0 if near < 7 else 0.0) + hidden
                cands.append((round(cost, 3), round(r, 3), x, z))
        if not cands:
            raise CastleError("Non c'è più spazio libero sull'isola: archivia o sposta un edificio.")
        cands.sort()
        _, _, x, z = cands[0]
        return {"x": round(x, 2), "z": round(z, 2)}


_STOP = {"della", "delle", "dello", "degli", "dei", "del", "di", "la", "le", "il", "lo", "gli", "una", "uno", "un",
         "per", "con", "sui", "sul", "sulla", "nella", "nelle", "nel", "in", "a", "e", "o", "che", "dove", "quali",
         "quale", "portami", "trova", "posso", "trovare", "documenti", "documento", "sono", "alla", "alle", "al",
         "sala", "stanza", "torre", "casa", "mostrami", "apri", "the", "and", "how", "what"}


def _clean_rules(r: dict) -> dict:
    def lst(k, n=40):
        return [str(x).strip()[:60] for x in (r.get(k) or []) if str(x).strip()][:n]
    return {"categories": lst("categories"), "tags": [t.lstrip("#") for t in lst("tags")],
            "types": lst("types"), "keywords": [_fold(k) for k in lst("keywords")]}


def _item(d: dict) -> dict:
    return {k: d.get(k) for k in ("id", "title", "type", "category", "tags", "excerpt", "created", "updated",
                                  "event_date", "favorite", "confidence", "object", "path", "room_origin")}


def floor_name(f: int) -> str:
    return "Piano terra" if f == 0 else f"Piano {f}"
