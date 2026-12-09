"""Knowledge schema: types, statuses, provenance levels and API models.

The canonical definition lives in docs/KNOWLEDGE_SCHEMA.md; keep both in sync.
"""
from __future__ import annotations

from enum import Enum
from typing import Any, Optional

from pydantic import BaseModel, Field


class KType(str, Enum):
    fact = "fact"
    opinion = "opinion"
    belief = "belief"
    preference = "preference"
    goal = "goal"
    project = "project"
    idea = "idea"
    experience = "experience"
    skill = "skill"
    decision = "decision"
    person = "person"
    event = "event"
    hypothesis = "hypothesis"
    reference = "reference"
    knowledge = "knowledge"
    # Additions to the specification (documented in KNOWLEDGE_SCHEMA.md):
    note = "note"        # unclassified capture (typically in 12_INBOX)
    system = "system"    # documentation of the system itself


class Confidence(str, Enum):
    confirmed = "confirmed"      # explicitly confirmed by the owner
    extracted = "extracted"      # extracted from a source (document, conversation)
    inferred = "inferred"        # AI-generated interpretation
    unverified = "unverified"    # assumption / provisional, needs confirmation
    outdated = "outdated"        # was true, is no longer current


# Statuses are free text in the files; these are the recognized values.
PROJECT_STATUSES = ["idea", "planned", "active", "on_hold", "completed", "abandoned", "unknown"]
GENERIC_STATUSES = ["draft", "current", "unprocessed", "processed", "archived"]

# Aspects of the identity profile (section 8 of the specification).
IDENTITY_ASPECTS = [
    "who_i_am", "background", "education", "professional_experience", "interests",
    "personality", "values", "ambitions", "strengths", "weaknesses",
    "learning_preferences", "aesthetic_preferences", "thinking_style", "philosophy",
]

# Canonical top-level sections of the vault.
SECTIONS: dict[str, dict[str, Any]] = {
    "00_SYSTEM": {"label": "Sistema", "default_type": "system",
                   "purpose": "Documentazione del sistema: architettura, schema, convenzioni, istruzioni per l'AI, changelog."},
    "01_IDENTITY": {"label": "Identità", "default_type": "fact",
                     "purpose": "Chi sei: biografia, profilo, background, valori, personalità, filosofia di vita."},
    "02_MIND": {"label": "Mente", "default_type": "opinion",
                 "purpose": "Come pensi: schemi di pensiero, interessi, opinioni, convinzioni, curiosità."},
    "03_KNOWLEDGE": {"label": "Conoscenza", "default_type": "knowledge",
                      "purpose": "Ciò che sai: conoscenze tecniche, programmazione, ingegneria, design, business, scienze."},
    "04_PROJECTS": {"label": "Progetti", "default_type": "project",
                     "purpose": "Progetti attivi, completati, abbandonati, idee future e collaborazioni."},
    "05_CREATIVE": {"label": "Creatività", "default_type": "project",
                     "purpose": "Worldbuilding, scrittura, design visivo, branding, ispirazioni, esperimenti creativi."},
    "06_PROFESSIONAL": {"label": "Professionale", "default_type": "experience",
                         "purpose": "Esperienze lavorative, clienti, portfolio, modelli di business, opportunità."},
    "07_PERSONAL": {"label": "Personale", "default_type": "experience",
                     "purpose": "Esperienze, eventi importanti, abitudini, riflessioni personali."},
    "08_GOALS": {"label": "Obiettivi", "default_type": "goal",
                  "purpose": "Obiettivi a breve e lungo termine, aspirazioni, roadmap."},
    "09_PREFERENCES": {"label": "Preferenze", "default_type": "preference",
                        "purpose": "Preferenze estetiche, strumenti, intrattenimento, modo di lavorare, riferimenti."},
    "10_DECISIONS": {"label": "Decisioni", "default_type": "decision",
                      "purpose": "Registro delle decisioni: alternative, motivazioni, esiti, lezioni apprese."},
    "11_TIMELINE": {"label": "Cronologia", "default_type": "event",
                     "purpose": "Eventi personali, milestone di progetto, cambiamenti importanti, in ordine cronologico."},
    "12_INBOX": {"label": "Inbox", "default_type": "note",
                  "purpose": "Materiale non ancora elaborato: note rapide, idee grezze, materiale temporaneo."},
    "13_RELATIONSHIPS": {"label": "Relazioni", "default_type": "person",
                          "purpose": "Persone, relazioni professionali, collaborazioni, contatti rilevanti."},
    "14_AI_CONTEXT": {"label": "Contesto AI", "default_type": "system",
                       "purpose": "Contesto per modelli AI: universale e specifico per provider."},
    "99_ASSETS": {"label": "Allegati", "default_type": "reference",
                   "purpose": "Immagini, PDF, audio, documenti e altri allegati (percorsi relativi)."},
}

# Canonical frontmatter key order when writing files. Unknown keys are kept, after these.
FIELD_ORDER = [
    "id", "title", "type", "category", "status", "created", "updated", "event_date",
    "source", "confidence", "identity_aspect", "tags", "related", "aliases", "schema_version",
]


class DocumentIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    type: KType = KType.note
    section: Optional[str] = None          # top-level folder; default derived from type
    subfolder: Optional[str] = None        # optional relative sub-path inside the section
    category: Optional[str] = None
    status: Optional[str] = None
    event_date: Optional[str] = None
    source: str = "user_input"
    confidence: Confidence = Confidence.confirmed
    identity_aspect: Optional[str] = None
    tags: list[str] = []
    related: list[Any] = []
    body: Optional[str] = None             # if None, the type template is used


class DocumentUpdate(BaseModel):
    base_hash: str                          # hash of the version the client edited
    frontmatter: dict[str, Any]
    body: str
    change_reason: Optional[str] = None


class CaptureIn(BaseModel):
    text: str = Field(min_length=1)
    title: Optional[str] = None
