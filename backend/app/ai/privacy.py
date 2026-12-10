"""AI operating modes and the guard every AI call goes through.

LOCAL     — only providers whose endpoint is on this computer (Ollama, a local
            OpenAI-compatible server) and the built-in embedder. Anything else is
            refused before a request is built.
ASSISTED  — an external provider may be used, but every operation that would send
            personal content needs an explicit approval for that single operation.
            Without it the API answers 428 with a preview of what would be sent.
CONNECTED — external providers may be used repeatedly without per-operation
            approval, but never with unrestricted access: excluded sections and
            documents marked `private: true` are never sent, and each operation is
            capped to a maximum number of sources. Writes to the knowledge base still
            require the owner's approval (they are proposals).

There is no automatic fallback: if the selected provider fails, the error is
reported and the user chooses what to do.
"""
from __future__ import annotations

from typing import Any, Optional

MODES = ("local", "assisted", "connected")

MODE_INFO = {
    "local": "Solo modelli ed embeddings su questo computer. Nessun dato personale lascia il dispositivo.",
    "assisted": "Puoi usare un provider esterno: per ogni operazione vedi cosa verrà inviato e la approvi.",
    "connected": "I provider esterni configurati lavorano senza conferma per ogni operazione, entro i limiti "
                 "di ambito: sezioni escluse e documenti privati non vengono mai inviati.",
}


class PrivacyError(Exception):
    """Raised when an operation is not allowed in the current mode (HTTP 403)."""


class ApprovalRequired(Exception):
    """Assisted mode: the operation needs explicit approval (HTTP 428)."""

    def __init__(self, preview: dict):
        super().__init__("Questa operazione invia dati a un provider esterno e richiede la tua approvazione.")
        self.preview = preview


def is_private(doc: dict, excluded_sections: list[str]) -> bool:
    """A document that must never reach an external provider."""
    if doc.get("section") in excluded_sections:
        return True
    fm = doc.get("frontmatter")
    if isinstance(fm, dict) and fm.get("private") in (True, "true", "yes", 1):
        return True
    return bool(doc.get("private"))


def authorize(mode: str, provider_local: bool, provider_label: str, operation: str, approved: bool,
              preview: Optional[dict] = None) -> bool:
    """Return True when the call is external. Raises when it is not allowed."""
    if provider_local:
        return False
    if mode == "local":
        raise PrivacyError(
            f"Modalità locale attiva: {provider_label} è un servizio esterno e non può ricevere dati. "
            "Usa un modello locale oppure cambia modalità nelle impostazioni AI.")
    if mode == "assisted" and not approved:
        raise ApprovalRequired({"operation": operation, "provider": provider_label, **(preview or {})})
    return True


def scope_sources(sources: list[dict], external: bool, excluded_sections: list[str], cap: Optional[int]) -> tuple[list[dict], int]:
    """Apply the data scope to retrieved sources. Returns (kept, withheld_count)."""
    if not external:
        return sources, 0
    kept = [s for s in sources if not is_private(s, excluded_sections)]
    withheld = len(sources) - len(kept)
    if cap is not None and len(kept) > cap:
        withheld += len(kept) - cap
        kept = kept[:cap]
    return kept, withheld


def preview_of(sources: list[dict], extra_chars: int = 0) -> dict[str, Any]:
    chars = sum(len(s.get("text", "")) for s in sources) + extra_chars
    return {
        "documents": sorted({s.get("title", "") for s in sources}),
        "passages": len(sources),
        "characters": chars,
        "estimated_tokens": max(1, chars // 4),
    }
