"""The four towers of SELF CASTLE.

A tower is a *logical view* over the one knowledge base: no document is moved,
copied or stored twice because of it. Each document is assigned to one tower by
a transparent, deterministic rule, and the reason is kept next to the result:

1. ``explicit`` – the document's frontmatter says ``tower: <key>`` (set by the
   user, or confirmed during import). This always wins.
2. ``section``  – the vault section the file lives in maps to one tower
   (e.g. 03_KNOWLEDGE → cultura, 07_PERSONAL → personale).
3. ``keywords`` – words in category, tags, title and type point to one tower.
4. ``type``     – the document type has a natural home (a project → lavoro).
5. ``default``  – nothing matched: the Torre della Cultura, the general archive.

Nothing here calls an AI model. An AI may *suggest* a tower during import; the
suggestion only becomes ``explicit`` when the user confirms it.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Any, Iterable, Optional

TOWERS: dict[str, dict[str, Any]] = {
    "cultura": {
        "label": "Torre della Cultura",
        "short": "Cultura",
        "description": "Studio, università, scienza, tecnologia, storia, filosofia, letteratura, libri, ricerca.",
        "private": False,
    },
    "lavoro": {
        "label": "Torre del Lavoro",
        "short": "Lavoro",
        "description": "Lavoro, aziende, clienti, sviluppo software, progetti professionali, preventivi, riunioni.",
        "private": False,
    },
    "creativita": {
        "label": "Torre della Creatività",
        "short": "Creatività",
        "description": "Design, grafica, scrittura, worldbuilding, arte, fotografia, 3D, branding, prompt, esperimenti.",
        "private": False,
    },
    "personale": {
        "label": "Torre Personale",
        "short": "Personale",
        "description": "Diario, riflessioni, esperienze, obiettivi, decisioni, relazioni, abitudini, crescita.",
        "private": True,
    },
}
TOWER_KEYS = tuple(TOWERS)
ALIASES = {"creatività": "creativita", "creativity": "creativita", "culture": "cultura",
           "work": "lavoro", "personal": "personale", "personali": "personale"}

SECTION_TOWER = {
    "03_KNOWLEDGE": "cultura",
    "06_PROFESSIONAL": "lavoro",
    "05_CREATIVE": "creativita",
    "01_IDENTITY": "personale",
    "02_MIND": "personale",
    "07_PERSONAL": "personale",
    "08_GOALS": "personale",
    "09_PREFERENCES": "personale",
    "10_DECISIONS": "personale",
    "11_TIMELINE": "personale",
    "13_RELATIONSHIPS": "personale",
}

# Word stems (accent-free, lower case). A stem matches the start of a word.
KEYWORDS: dict[str, tuple[str, ...]] = {
    "cultura": (
        "universit", "studi", "esam", "cors", "lezion", "ingegner", "matemat", "fisic", "chimic",
        "informatic", "scienz", "scientif", "tecnolog", "storia", "storic", "filosof", "letteratur",
        "libr", "book", "articol", "paper", "ricerc", "research", "appunt", "tesi", "algoritm",
        "teori", "biolog", "economi", "lingu", "learning", "study", "course", "science", "history",
        "math", "lettur", "saggi", "manual", "enciclop", "wiki", "reading",
    ),
    "lavoro": (
        "lavor", "aziend", "client", "business", "impres", "startup", "preventiv", "fattur",
        "riunion", "meeting", "portfolio", "carrier", "career", "colloqu", "contratt", "professional",
        "freelanc", "consulenz", "vendit", "marketing", "commerc", "sviluppo-software", "software",
        "devops", "deploy", "backend", "frontend", "api", "sprint", "roadmap", "stakeholder", "cv",
        "curricul", "job", "work", "company", "offert", "budget", "documentazione-tecnic",
    ),
    "creativita": (
        "design", "grafic", "illustr", "disegn", "scrittur", "racconto", "romanz", "poesi", "worldbuild",
        "arte", "artist", "art", "fotograf", "photo", "3d", "modell", "blender", "stampa-3d", "stampa3d",
        "brand", "logo", "concept", "creativ", "prompt", "midjourney", "esperiment", "music", "musica",
        "video", "anim", "fumett", "personagg", "ambientazion", "sketch", "palette", "typograph", "font",
    ),
    "personale": (
        "diari", "riflession", "esperienz", "obiettiv", "decision", "pensier", "interess", "preferen",
        "relazion", "famigli", "amic", "event", "abitudin", "crescit", "salut", "benessere", "vita",
        "personal", "emozion", "sogn", "ricord", "viagg", "journal", "habit", "goal", "mood", "umore",
        "valori", "identit", "sport", "allenament",
    ),
}

TYPE_TOWER = {
    "knowledge": "cultura", "reference": "cultura", "hypothesis": "cultura",
    "skill": "lavoro", "project": "lavoro",
    "idea": "creativita",
    "fact": "personale", "opinion": "personale", "belief": "personale", "preference": "personale",
    "goal": "personale", "experience": "personale", "decision": "personale", "person": "personale",
    "event": "personale",
}

_WORD_RE = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


def normalize_key(value: Any) -> Optional[str]:
    """The tower key for a user-supplied value, or None when it names no tower."""
    if value is None:
        return None
    k = _fold(str(value)).strip().replace(" ", "")
    k = k.removeprefix("torre")
    for prefix in ("", "della", "del", "dei"):
        c = k.removeprefix(prefix)
        c = ALIASES.get(c, c)
        if c in TOWERS:
            return c
    return None


def _fold(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", s.lower()) if not unicodedata.combining(c))


def _words(parts: Iterable[Any]) -> list[str]:
    out: list[str] = []
    for p in parts:
        if not p:
            continue
        text = _fold(str(p))
        for w in _WORD_RE.findall(text):
            out.append(w)
            out.extend(x for x in w.split("-") if x != w)
    return out


def score_text(parts: Iterable[Any]) -> dict[str, int]:
    """How many words of `parts` point at each tower (word starts with a stem)."""
    words = _words(parts)
    scores = {k: 0 for k in TOWERS}
    for w in words:
        for tower, stems in KEYWORDS.items():
            if any(w.startswith(s) if len(s) > 3 else w == s for s in stems):
                scores[tower] += 1
    return scores


def _best(scores: dict[str, int]) -> Optional[str]:
    top = max(scores.values())
    if top <= 0:
        return None
    winners = [k for k, v in scores.items() if v == top]
    return winners[0] if len(winners) == 1 else None


def classify(fm: dict, section: str, title: str = "", tags: Iterable[str] = (),
             type_: Optional[str] = None, rules: Optional[dict] = None) -> tuple[str, str]:
    """(building, origin) for a document. See the module docstring for the order.

    `rules` (from the castle) adds the buildings built by the user: ``tower: <slug>``
    names one of them explicitly, and their categories/tags rules come right after an
    explicit choice. A slug of an archived building is ignored (its documents go back
    to the building the rest of their metadata points to)."""
    explicit = normalize_key(fm.get("tower"))
    if explicit:
        return explicit, "explicit"
    if rules:
        raw = str(fm.get("tower") or "").strip()
        if raw and raw in rules.get("slugs", ()):
            return raw, "explicit"
        if rules.get("custom"):
            cat = _fold(str(fm.get("category") or "")).strip()
            tagset = {_fold(str(t)).strip().lstrip("#") for t in tags}
            for slug, cats, tg in rules["custom"]:
                if (cat and cat in cats) or (tagset & tg):
                    return slug, "rule"
    if section in SECTION_TOWER:
        return SECTION_TOWER[section], "section"
    by_words = _best(score_text([fm.get("category"), " ".join(map(str, tags)), title]))
    if by_words:
        return by_words, "keywords"
    if type_ and type_ in TYPE_TOWER:
        return TYPE_TOWER[type_], "type"
    return "cultura", "default"


def suggest(filename: str, text: str = "", kind: str = "", type_: Optional[str] = None) -> dict:
    """A tower suggestion for a file being imported, with a readable reason.

    Used by the Ingestion Chamber. Never final: the user confirms or changes it.
    """
    head = text[:4000]
    scores = score_text([filename.replace("_", " "), head])
    name_scores = score_text([filename.replace("_", " ")])
    for k, v in name_scores.items():           # words in the file name weigh more
        scores[k] += 2 * v
    best = _best(scores)
    if best:
        hits = scores[best]
        return {"tower": best, "origin": "keywords",
                "reason": f"{hits} parol{'a' if hits == 1 else 'e'} del file rimandano alla {TOWERS[best]['label']}.",
                "scores": scores}
    if kind in ("image", "video", "audio", "svg"):
        return {"tower": "creativita", "origin": "type",
                "reason": "È un file multimediale: proposta la Torre della Creatività.", "scores": scores}
    if kind == "code":
        return {"tower": "lavoro", "origin": "type",
                "reason": "È codice sorgente: proposta la Torre del Lavoro.", "scores": scores}
    if type_ and type_ in TYPE_TOWER:
        t = TYPE_TOWER[type_]
        return {"tower": t, "origin": "type",
                "reason": f"Il tipo «{type_}» ha casa nella {TOWERS[t]['label']}.", "scores": scores}
    return {"tower": "cultura", "origin": "default",
            "reason": "Nessun indizio chiaro: proposta la Torre della Cultura, l'archivio generale.", "scores": scores}


def describe() -> list[dict]:
    return [{"key": k, **v} for k, v in TOWERS.items()]
