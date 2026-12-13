"""Vault initialization: folder structure, system documents, templates, optional onboarding drafts.

Idempotent and non-destructive: an existing file is never overwritten.
The initial profile is optional: see onboarding_candidates() / onboarding_document().
"""
from __future__ import annotations

from .schema import SECTIONS
from .storage import Vault, serialize, slugify, today

SUBFOLDERS = {
    "01_IDENTITY": [],
    "02_MIND": [],
    "03_KNOWLEDGE": ["tecnologia", "programmazione", "ingegneria", "design", "business", "scienze", "discipline-umanistiche", "altro"],
    "04_PROJECTS": ["attivi", "completati", "abbandonati", "idee-future", "collaborazioni"],
    "05_CREATIVE": ["worldbuilding", "scrittura", "design-visivo", "branding", "ispirazione", "esperimenti"],
    "06_PROFESSIONAL": ["esperienze", "clienti", "portfolio", "modelli-di-business", "sviluppo-professionale", "opportunita"],
    "07_PERSONAL": ["esperienze", "eventi", "abitudini", "riflessioni"],
    "08_GOALS": ["breve-termine", "lungo-termine", "roadmap"],
    "09_PREFERENCES": [],
    "10_DECISIONS": [],
    "11_TIMELINE": [],
    "12_INBOX": [],
    "13_RELATIONSHIPS": ["persone"],
    "14_AI_CONTEXT": ["exports"],
    "99_ASSETS": ["images", "pdf", "audio", "documents", "other"],
}

STIGNORE = """// Syncthing ignore patterns for SELF CASTLE (formerly SECOND SELF)
// Temporary files written by the app during atomic saves
(?d).*.tmp
// OS clutter
(?d).DS_Store
(?d)Thumbs.db
(?d)desktop.ini
"""

OLD_PROJECT_TEMPLATE = """# {{title}}

## Descrizione

## Obiettivi

## Idee

## Task e milestone
- [ ] 

## Competenze correlate

## Persone coinvolte

## Documenti

## Storico
- {{today}} — Creato.

## Fonti
"""

TEMPLATES = {
    "project": """# {{title}}

## Descrizione

## Obiettivo

## Attività

## Milestone

## Idee

## Competenze correlate

## Persone coinvolte

## Documenti

## Storico
- {{today}} — Creato.

## Fonti
""",
    "idea": """# {{title}}

## L'idea

## Perché è interessante

## Collegamenti

## Prossimi passi

## Fonti
""",
    "decision": """# {{title}}

## Contesto

## Alternative considerate

## Decisione

## Motivazioni

## Esito

## Lezioni apprese

## Fonti
""",
    "person": """# {{title}}

## Chi è

## Contesto della relazione

## Collaborazioni e progetti condivisi

## Note

## Fonti
""",
    "event": """# {{title}}

## Cosa è successo

## Perché è importante

## Collegamenti

## Fonti
""",
    "goal": """# {{title}}

## Obiettivo

## Perché

## Criteri di successo

## Roadmap
- [ ]

## Fonti
""",
    "skill": """# {{title}}

## Livello e contesto

## Dove l'ho usata

## Da approfondire

## Fonti
""",
    "experience": """# {{title}}

## Contesto

## Cosa ho fatto

## Cosa ho imparato

## Fonti
""",
    "note": """# {{title}}

""",
}
GENERIC_TEMPLATE = """# {{title}}

## Contenuto

## Contesto

## Collegamenti

## Fonti
"""

SYSTEM_DOCS = {
    "README.md": ("SELF CASTLE — Leggimi", """# SELF CASTLE

Questa cartella è la **memoria digitale permanente** del suo proprietario.
È composta solo da file Markdown con metadati YAML: leggibili da qualsiasi editor, senza formati proprietari.

- I dati appartengono all'utente. L'AI è sostituibile. La base di conoscenza è permanente.
- L'applicazione SELF CASTLE è solo un'interfaccia: senza di essa questi file restano completi e leggibili.
- Le cartelle che iniziano con `_` (storico, modelli, cestino, conflitti) sono gestite dall'applicazione ma restano file normali.

Vedi [[schema-conoscenza]] e [[convenzioni-dati]].
"""),
    "SCHEMA.md": ("Schema della conoscenza", """# Schema della conoscenza

Ogni documento è un file `.md` con frontmatter YAML:

```yaml
id: identificativo-unico-a1b2c3   # stabile, non cambia mai (anche se il file viene spostato)
title: Titolo
type: project                      # vedi tipi sotto
category: progetti
status: active                     # facoltativo
created: 2026-01-01                # data di registrazione
updated: 2026-01-02                # ultima modifica
event_date: 2025-06-01             # data dell'evento reale (diversa dalla data di registrazione)
source: user_input                 # provenienza
confidence: confirmed              # livello di certezza
tags: [esempio]
related:
  - altro-documento-id             # oppure {id: altro-id, rel: part_of}
schema_version: 1
# facoltativi
favorite: true                     # preferito
archived: true                     # archiviato (nascosto dalle viste normali, non cancellato)
priority: high                     # low, medium, high (progetti)
start_date: 2026-01-10             # progetti
target_date: 2026-03-31            # scadenza prevista (progetti)
objective: Frase sull'obiettivo    # progetti
inbox_status: unprocessed          # solo elementi della Inbox
attachments: [99_ASSETS/pdf/2026/ab12cd34-file.pdf]   # originali importati
source_hash: sha256...             # impronta del file importato (evita duplicati)
```

I campi sconosciuti vengono conservati: l'app non li cancella mai.

## Tipi
fact, opinion, belief, preference, goal, project, idea, experience, skill, decision,
person, event, hypothesis, reference, knowledge — più `note` (nota non classificata) e `system`.

## Livelli di certezza (confidence)
- `confirmed` — confermato esplicitamente dal proprietario
- `extracted` — estratto da una fonte (documento, conversazione)
- `inferred` — interpretazione generata da un'AI
- `unverified` — ipotesi o dato provvisorio da confermare
- `outdated` — era vero, non è più attuale (non si cancella)

## Stati dei progetti
idea, planning, active, on_hold, completed, archived, abandoned, unknown (da confermare).
(`planned` delle versioni precedenti è riconosciuto come `planning`.)

Nei progetti, le attività sono checklist Markdown (`- [ ]` / `- [x]`) sotto `## Attività`
e le milestone sotto `## Milestone`: l'avanzamento è calcolato da lì.

## Inbox
Stati: unprocessed, in_review, accepted, rejected, archived.
Nulla viene scartato in silenzio: un elemento rifiutato resta nella Inbox con il suo stato.

## Collegamenti
- Nel frontmatter: `related`, con tipo facoltativo:
  related, part_of, supports, contradicts, affects, uses, involves,
  inspired_by, depends_on, derived_from, mentions.
- Nel testo: `[[id-del-documento]]` oppure `[[id|testo visibile]]`.
"""),
    "CONVENZIONI.md": ("Convenzioni dei dati", """# Convenzioni dei dati

1. **Percorsi relativi**: gli allegati stanno in `99_ASSETS/` e si citano con percorsi relativi. Mai percorsi assoluti.
2. **Niente segreti**: chiavi API e password non vanno mai in questa cartella.
3. **Storico**: ogni modifica fatta dall'app salva la versione precedente in `00_SYSTEM/_history/<id>/`.
4. **Cancellazione**: i documenti eliminati vengono spostati in `00_SYSTEM/_trash/`, non distrutti.
5. **Conflitti**: le versioni in conflitto (Syncthing `*.sync-conflict-*` o salvataggi concorrenti in `00_SYSTEM/_conflicts/`) non vengono mai sovrascritte: vanno riconciliate a mano.
6. **Provenienza**: le informazioni non confermate hanno `confidence: unverified`; le interpretazioni AI `inferred`. Un'inferenza non è mai un fatto personale confermato.
7. **Date**: `created` = quando è stato registrato, `updated` = ultima modifica, `event_date` = quando è successo davvero.
"""),
    "ISTRUZIONI_AI.md": ("Istruzioni per l'AI", """# Istruzioni per qualsiasi modello AI

Quando usi questa base di conoscenza:
- Rispondi solo sulla base dei documenti forniti e citane gli `id`.
- Se l'informazione non c'è, dillo esplicitamente. Non inventare ricordi.
- Distingui `confirmed` da `unverified`/`inferred`: non presentare ipotesi come fatti.
- Non riscrivere il profilo identitario: proponi modifiche, che il proprietario approva.
- I documenti `outdated` descrivono il passato, non il presente.
"""),
    "CHANGELOG.md": ("Changelog della vault", f"""# Changelog della vault

- {today()} — Vault creata con la struttura iniziale di SELF CASTLE (schema v1).
"""),
}

SEED = [
    # (folder, filename, frontmatter extras, body)
    ("01_IDENTITY", "chi-sono", {
        "id": "seed-chi-sono", "title": "Chi sono — profilo provvisorio", "type": "fact", "identity_aspect": "who_i_am",
        "tags": ["profilo", "da-confermare"],
        "related": ["seed-formazione", "seed-interessi", "seed-esperienza-it"]},
     """# Chi sono — profilo provvisorio

> Profilo iniziale creato da informazioni preliminari. **Tutto è da confermare.**
> Nessuna caratteristica personale è stata dedotta oltre a quanto elencato.

## Informazioni note (da confermare)
- Studia ingegneria informatica e ha interesse per il web design → [[seed-formazione|Formazione]]
- Lavora con software e progetti legati all'IT → [[seed-esperienza-it|Lavoro con software e progetti IT]]
- Interessi in ingegneria, tecnologia, design, scrittura creativa, business e sperimentazione → [[seed-interessi|Interessi]]

## Informazioni mancanti
- Biografia, background, personalità, valori, ambizioni, punti di forza e di debolezza,
  filosofia personale: **nessuna informazione disponibile**.
"""),
    ("01_IDENTITY", "formazione", {
        "id": "seed-formazione", "title": "Formazione", "type": "fact", "identity_aspect": "education",
        "tags": ["formazione", "da-confermare"]},
     """# Formazione

- Studia **ingegneria informatica** (da confermare: ateneo, anno, stato degli studi).
- Ha interesse per il **web design**.

## Informazioni mancanti
- Percorso di studi precedente, titoli conseguiti, date.
"""),
    ("02_MIND", "interessi", {
        "id": "seed-interessi", "title": "Interessi", "type": "preference", "identity_aspect": "interests",
        "tags": ["interessi", "da-confermare"],
        "related": ["seed-domor-design", "seed-agatha"]},
     """# Interessi

Interessi indicati (da confermare, nessun ordine di importanza):
- Ingegneria e tecnologia
- Web design
- Stampa 3D, design industriale, branding, sviluppo prodotto → [[seed-domor-design|Domor Design]]
- Scrittura creativa e worldbuilding fantasy → [[seed-agatha|Agatha]]
- Business, imprenditorialità e servizi digitali → [[seed-imprenditorialita|Esplorazioni imprenditoriali]]
- Sperimentazione
"""),
    ("06_PROFESSIONAL/esperienze", "software-e-progetti-it", {
        "id": "seed-esperienza-it", "title": "Lavoro con software e progetti IT", "type": "experience",
        "identity_aspect": "professional_experience", "tags": ["lavoro", "it", "da-confermare"],
        "related": ["seed-siti-ristoranti", "seed-web-moderno"]},
     """# Lavoro con software e progetti IT

- Lavora con software e progetti legati all'IT (ruolo, contesto e periodo da confermare).

## Esempi noti
- Demo di siti web per ristoranti e proposte di web design → [[seed-siti-ristoranti|Demo di siti web per ristoranti]]
"""),
    ("06_PROFESSIONAL/modelli-di-business", "imprenditorialita-servizi-digitali", {
        "id": "seed-imprenditorialita", "title": "Esplorazioni imprenditoriali e servizi digitali",
        "type": "experience", "tags": ["business", "da-confermare"],
        "related": ["seed-siti-ristoranti", "seed-domor-design"]},
     """# Esplorazioni imprenditoriali e servizi digitali

- Ha esplorato l'imprenditorialità e i servizi digitali (dettagli, periodo ed esiti da confermare).
"""),
    ("03_KNOWLEDGE/programmazione", "react-e-tecnologie-web-moderne", {
        "id": "seed-web-moderno", "title": "React, web moderno e sviluppo assistito da AI", "type": "skill",
        "tags": ["react", "web", "ai", "da-confermare"], "related": ["seed-claude-code"]},
     """# React, web moderno e sviluppo assistito da AI

- Ha sperimentato con **React**, tecnologie web moderne e sviluppo assistito da AI.
- Livello di competenza: **non indicato**.
"""),
    ("04_PROJECTS", "demo-siti-web-ristoranti", {
        "id": "seed-siti-ristoranti", "title": "Demo di siti web per ristoranti", "type": "project",
        "status": "unknown", "tags": ["web-design", "da-confermare"],
        "related": ["seed-web-moderno", "seed-imprenditorialita"]},
     """# Demo di siti web per ristoranti

## Descrizione
Demo di siti web per ristoranti e proposte di web design.

## Stato
Sconosciuto — **non si assume che il progetto sia attivo**.
"""),
    ("04_PROJECTS", "domor-design", {
        "id": "seed-domor-design", "title": "Domor Design", "type": "project", "status": "unknown",
        "tags": ["stampa-3d", "product-design", "branding", "da-confermare"],
        "related": ["seed-interessi", "seed-imprenditorialita"]},
     """# Domor Design

## Descrizione
Progetto di stampa 3D e product design.

## Stato
Sconosciuto — **non si assume che il progetto sia attivo**.
"""),
    ("05_CREATIVE/worldbuilding", "agatha", {
        "id": "seed-agatha", "title": "Agatha — worldbuilding fantasy", "type": "project", "status": "unknown",
        "category": "creatività", "tags": ["worldbuilding", "fantasy", "conlang", "da-confermare"],
        "related": ["seed-interessi"]},
     """# Agatha — worldbuilding fantasy

## Descrizione
Ampio progetto di worldbuilding fantasy.

## Elementi esplorati
- Lingue costruite
- Geografia immaginaria
- Sistemi magici
- Documentazione del mondo

## Stato
Sconosciuto — **non si assume che il progetto sia attivo**.
"""),
    ("04_PROJECTS", "esplorazioni-claude-code-e-strumenti-ai", {
        "id": "seed-claude-code", "title": "Esplorazioni con Claude Code e strumenti di sviluppo AI",
        "type": "project", "status": "unknown", "tags": ["ai", "sviluppo", "da-confermare"],
        "related": ["seed-web-moderno"]},
     """# Esplorazioni con Claude Code e strumenti di sviluppo AI

## Descrizione
Progetti che coinvolgono Claude Code e altri strumenti di sviluppo basati su AI.

## Stato
Sconosciuto — **non si assume che il progetto sia attivo**.
"""),
]


def _write_if_missing(vault: Vault, rel: str, text: str) -> bool:
    p = vault.abs(rel)
    if p.exists():
        return False
    vault.write_atomic(rel, text)
    return True


def init_vault(vault: Vault) -> list[str]:
    created: list[str] = []
    vault.root.mkdir(parents=True, exist_ok=True)
    for section, meta in SECTIONS.items():
        (vault.root / section).mkdir(exist_ok=True)
        for sub in SUBFOLDERS.get(section, []):
            (vault.root / section / sub).mkdir(parents=True, exist_ok=True)
        if section == "99_ASSETS":
            continue
        rel = f"{section}/README.md"
        fm = {"id": f"section-{section.lower()}", "title": f"{meta['label']} — scopo della sezione",
              "type": "system", "category": "sistema", "created": today(), "updated": today(),
              "source": "system", "confidence": "confirmed", "schema_version": 1}
        if _write_if_missing(vault, rel, serialize(fm, f"# {meta['label']}\n\n{meta['purpose']}\n")):
            created.append(rel)

    for name, (title, body) in SYSTEM_DOCS.items():
        if name == "README.md":
            continue  # section README for 00_SYSTEM already exists; keep the vault README at root
        sid = {"SCHEMA.md": "schema-conoscenza", "CONVENZIONI.md": "convenzioni-dati",
               "ISTRUZIONI_AI.md": "istruzioni-ai", "CHANGELOG.md": "changelog-vault"}[name]
        fm = {"id": sid, "title": title, "type": "system", "category": "sistema", "created": today(),
              "updated": today(), "source": "system", "confidence": "confirmed", "schema_version": 1}
        if _write_if_missing(vault, f"00_SYSTEM/{name}", serialize(fm, body)):
            created.append(f"00_SYSTEM/{name}")
    readme_title, readme_body = SYSTEM_DOCS["README.md"]
    readme_fm = {"id": "vault-readme", "title": readme_title, "type": "system", "category": "sistema",
                 "created": today(), "updated": today(), "source": "system", "confidence": "confirmed",
                 "schema_version": 1}
    if _write_if_missing(vault, "README.md", serialize(readme_fm, readme_body)):
        created.append("README.md")

    for type_, body in TEMPLATES.items():
        if _write_if_missing(vault, f"00_SYSTEM/_templates/{type_}.md", body):
            created.append(f"00_SYSTEM/_templates/{type_}.md")
    for type_ in ("fact", "opinion", "belief", "preference", "hypothesis", "reference", "knowledge", "system"):
        if _write_if_missing(vault, f"00_SYSTEM/_templates/{type_}.md", GENERIC_TEMPLATE):
            created.append(f"00_SYSTEM/_templates/{type_}.md")

    _write_if_missing(vault, ".stignore", STIGNORE)

    # Upgrade the Phase 1 project template (untouched copies only) so milestones are recognized.
    tpl = vault.abs("00_SYSTEM/_templates/project.md")
    norm = lambda t: [ln.rstrip() for ln in t.strip().splitlines()]  # noqa: E731
    if tpl.exists() and norm(tpl.read_text(encoding="utf-8")) == norm(OLD_PROJECT_TEMPLATE):
        vault.write_atomic("00_SYSTEM/_templates/project.md", TEMPLATES["project"])
    return created


# -- optional onboarding -----------------------------------------------------------------
TOPICS = [
    ("topic-background", "01_IDENTITY", "Identità e background", "fact", "background",
     ["Dove sei cresciuto/a e quali esperienze ti hanno formato?", "Quali momenti consideri decisivi?"]),
    ("topic-competenze-tecniche", "03_KNOWLEDGE/tecnologia", "Competenze tecniche", "skill", None,
     ["Quali linguaggi, strumenti e tecnologie conosci? A che livello?", "Dove li hai usati?"]),
    ("topic-stampa-3d", "03_KNOWLEDGE/ingegneria", "Stampa 3D e sviluppo prodotto", "knowledge", None,
     ["Che stampanti, materiali e software usi?", "Cosa hai imparato finora?"]),
    ("topic-scrittura-creativa", "05_CREATIVE/scrittura", "Scrittura creativa", "experience", None,
     ["Cosa scrivi e da quanto tempo?", "Quali progetti di scrittura hai avviato o concluso?"]),
    ("topic-idee-business", "06_PROFESSIONAL/modelli-di-business", "Idee di business", "idea", None,
     ["Quali idee di business hai avuto?", "Quali hai provato, e con quale esito?"]),
    ("topic-obiettivi", "08_GOALS", "Obiettivi personali", "goal", "ambitions",
     ["Cosa vuoi ottenere nei prossimi 12 mesi?", "E nei prossimi 5 anni?"]),
    ("topic-preferenze", "09_PREFERENCES", "Preferenze personali", "preference", "aesthetic_preferences",
     ["Quali strumenti, stili e modi di lavorare preferisci?", "Cosa ti ispira?"]),
]


def onboarding_candidates() -> list[dict]:
    out = []
    for folder, name, extra, body in SEED:
        out.append({"key": extra["id"], "title": extra["title"], "type": extra["type"], "folder": folder,
                    "group": "known", "description": "Bozza basata su informazioni preliminari: da confermare.",
                    "preview": body})
    for key, folder, title, type_, aspect, questions in TOPICS:
        out.append({"key": key, "title": title, "type": type_, "folder": folder, "group": "topic",
                    "description": "Documento vuoto con domande guida: lo compili tu.",
                    "preview": "\n".join(f"- {q}" for q in questions)})
    return out


def onboarding_document(key: str) -> tuple[str, dict, str] | None:
    """(relative path, frontmatter, body) of an onboarding candidate. Content is always a draft."""
    for folder, name, extra, body in SEED:
        if extra["id"] == key:
            fm = {"category": SECTIONS[folder.split("/")[0]]["label"].lower(), "status": None,
                  "created": today(), "updated": today(), "source": "onboarding",
                  "confidence": "unverified", "schema_version": 1, **extra}
            return f"{folder}/{name}.md", fm, body
    for k, folder, title, type_, aspect, questions in TOPICS:
        if k == key:
            fm = {"id": k, "title": title, "type": type_,
                  "category": SECTIONS[folder.split("/")[0]]["label"].lower(), "status": "draft",
                  "created": today(), "updated": today(), "source": "onboarding",
                  "confidence": "unverified", "identity_aspect": aspect, "tags": ["onboarding"],
                  "schema_version": 1}
            body = (f"# {title}\n\n> Bozza da completare: nessuna informazione è stata inserita "
                    "automaticamente. Quando il contenuto è corretto, imposta la certezza su "
                    "“Confermato”.\n\n## Domande guida\n" + "\n".join(f"- {q}" for q in questions)
                    + "\n\n## Risposte\n\n")
            return f"{folder}/{slugify(title)}.md", fm, body
    return None
