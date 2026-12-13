"""The Librarian: grounded answers over the owner's knowledge base.

Flow of one question:
  1. retrieve passages (hybrid search) and apply the privacy scope;
  2. guard the call (mode, approval) — before anything is streamed;
  3. stream the answer from the selected model;
  4. verify citations: only numbers that correspond to a passage actually given
     to the model survive; anything else is removed and reported;
  5. store the exchange with its sources and log the operation (no content).

When retrieval finds nothing the model is told so explicitly, and the interface
shows that the answer has no support in the library.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Iterator, Optional

from . import privacy
from .providers import Provider, ProviderError
from .service import AI
from .store import new_token, now_iso

FOLLOW_MARK = "<<<SEGUITI>>>"
CITE = re.compile(r"\[(\d+(?:\s*[,;]\s*\d+)*)\]")

CONFIDENCE_IT = {"confirmed": "confermato dal proprietario", "extracted": "estratto da una fonte",
                 "inferred": "interpretazione AI", "unverified": "da verificare", "outdated": "superato"}

SYSTEM = """Sei Callimaco, il bibliotecario di SELF CASTLE, l'archivio personale privato del suo proprietario.
Conosci la collezione solo attraverso i passaggi che ti vengono forniti in <fonti>. Rispondi in italiano,
in modo chiaro e preciso, come uno studioso che consulta l'archivio.

Regole, da rispettare sempre:
1. Ogni affermazione sul proprietario (progetti, idee, decisioni, preferenze, esperienze, competenze,
   obiettivi) deve basarsi sulle fonti e citarle con il loro numero tra parentesi quadre, es. [2].
2. Non inventare fonti, numeri di fonte, date, nomi o contenuti. Usa solo i numeri presenti in <fonti>.
3. Se le fonti non contengono abbastanza informazioni, dillo esplicitamente all'inizio
   ("Nella biblioteca non trovo…") e non riempire i vuoti con supposizioni.
4. Rispetta il livello di certezza di ogni fonte: distingui fatti confermati, informazioni estratte da
   documenti, opinioni e preferenze, ipotesi da verificare e informazioni superate. Se una fonte è
   "superata" o due fonti si contraddicono, segnalalo.
5. Se aggiungi una tua deduzione, presentala come "Interpretazione:" e non come un fatto.
6. Puoi usare conoscenza generale non personale, dichiarandola come tale e senza attribuirla al proprietario.
7. Per domande complesse usa brevi sezioni con titoli; altrimenti rispondi in pochi paragrafi.

Alla fine della risposta, su una nuova riga, scrivi esattamente {mark} seguito da 2 o 3 domande di
approfondimento brevi separate da " | ". Non aggiungere altro dopo.""".replace("{mark}", FOLLOW_MARK)


def format_sources(sources: list[dict]) -> str:
    if not sources:
        return "<fonti>\nNessun passaggio pertinente trovato nella biblioteca.\n</fonti>"
    out = ["<fonti>"]
    for i, s in enumerate(sources, 1):
        meta = [f"«{s['title']}»"]
        if s.get("heading"):
            meta.append(f"sezione: {s['heading']}")
        if s.get("type"):
            meta.append(f"tipo: {s['type']}")
        if s.get("confidence"):
            meta.append(f"certezza: {CONFIDENCE_IT.get(s['confidence'], s['confidence'])}")
        if s.get("event_date") or s.get("created"):
            meta.append(f"data: {s.get('event_date') or s.get('created')}")
        if s.get("source") and s["source"] != "user_input":
            meta.append(f"origine: {s['source']}")
        out.append(f"[{i}] " + " — ".join(meta) + "\n" + s["text"].strip())
    out.append("</fonti>")
    return "\n\n".join(out)


def split_followups(text: str) -> tuple[str, list[str]]:
    if FOLLOW_MARK not in text:
        return text.strip(), []
    body, _, tail = text.partition(FOLLOW_MARK)
    qs = [q.strip(" -•\n\t") for q in tail.replace("\n", " | ").split("|")]
    return body.strip(), [q for q in qs if len(q) > 3][:3]


def verify_citations(text: str, n_sources: int) -> tuple[str, list[int], list[int]]:
    """Keep only citations that point to a provided source. Returns (text, used, invalid)."""
    used: set[int] = set()
    invalid: set[int] = set()

    def fix(m: re.Match) -> str:
        nums = [int(x) for x in re.split(r"\s*[,;]\s*", m.group(1))]
        good = [n for n in nums if 1 <= n <= n_sources]
        invalid.update(n for n in nums if not 1 <= n <= n_sources)
        used.update(good)
        return "".join(f"[{n}]" for n in good)

    return CITE.sub(fix, text), sorted(used), sorted(invalid)


def public_source(s: dict, i: int) -> dict:
    keep = ("chunk_id", "doc_id", "title", "type", "section", "path", "heading", "text", "start_line", "end_line",
            "confidence", "created", "event_date", "source", "tags", "score", "similarity", "reasons", "tower")
    return {"n": i, **{k: s.get(k) for k in keep}}


@dataclass
class Plan:
    chat: dict
    question: str
    sources: list[dict]
    withheld: int
    provider: Provider
    model: str
    external: bool
    messages: list[dict] = field(default_factory=list)


class Librarian:
    def __init__(self, ai: AI):
        self.ai = ai

    # -- conversations ----------------------------------------------------------------
    def new_chat(self, title: str = "Nuova consultazione") -> dict:
        chat = {"id": new_token("chat"), "title": title, "created": now_iso(), "updated": now_iso(), "messages": []}
        self.ai.store.chat_save(chat)
        return chat

    def get_chat(self, cid: str) -> dict:
        chat = self.ai.store.chat_get(cid)
        if not chat:
            raise KeyError(cid)
        return chat

    # -- planning (everything that can fail before streaming) ---------------------------------
    def prepare(self, chat_id: Optional[str], question: str, approved: bool = False,
                override: Optional[dict] = None, filters: Optional[dict] = None,
                edit_index: Optional[int] = None, regenerate: bool = False, k: int = 8) -> Plan:
        chat = self.get_chat(chat_id) if chat_id else self.new_chat(question.strip()[:70] or "Nuova consultazione")
        msgs = chat["messages"]
        if regenerate:
            while msgs and msgs[-1]["role"] == "assistant":
                msgs.pop()
            if not msgs:
                raise ValueError("Non c'è una domanda da rigenerare.")
            question = msgs.pop()["content"]
        elif edit_index is not None:
            if not (0 <= edit_index < len(msgs)) or msgs[edit_index]["role"] != "user":
                raise ValueError("Messaggio da modificare non valido.")
            del msgs[edit_index:]
        question = question.strip()
        if not question:
            raise ValueError("Scrivi una domanda.")

        p, model = self.ai.route("chat", override)
        prev_user = next((m["content"] for m in reversed(msgs) if m["role"] == "user"), None)
        rq = f"{prev_user} {question}" if prev_user and len(question.split()) < 6 else question
        # Retrieval may itself need approval (external embedder) — same consent covers it.
        sources = self.ai.retrieve(rq, k=k, filters=filters, approved=approved)
        external_target = not p.local
        sources, withheld = self.ai.scope(sources, external_target)
        history = [{"role": m["role"], "content": m["content"]} for m in msgs[-6:]]
        user = f"{format_sources(sources)}\n\nDomanda: {question}"
        hist_chars = sum(len(m["content"]) for m in history)
        external = privacy.authorize(
            self.ai.mode, p.local, p.label, "domanda al Bibliotecario", approved,
            {**privacy.preview_of(sources, len(question) + hist_chars), "model": model,
             "withheld": withheld, "history_messages": len(history)})
        return Plan(chat, question, sources, withheld, p, model, external, history + [{"role": "user", "content": user}])

    # -- answering -----------------------------------------------------------------------------
    def run(self, plan: Plan) -> Iterator[dict]:
        chat = plan.chat
        ref = new_token("msg")
        chat["messages"].append({"role": "user", "content": plan.question, "at": now_iso()})
        if len(chat["messages"]) == 1:
            chat["title"] = plan.question[:70]
        self.ai.store.chat_save(chat)
        yield {"type": "meta", "chat_id": chat["id"], "title": chat["title"], "provider": plan.provider.label,
               "provider_id": plan.provider.pid, "model": plan.model, "external": plan.external,
               "grounded": bool(plan.sources), "withheld": plan.withheld,
               "sources": [public_source(s, i) for i, s in enumerate(plan.sources, 1)]}
        parts: list[str] = []
        try:
            for piece in plan.provider.stream(plan.messages, plan.model, SYSTEM, max_tokens=2048):
                parts.append(piece)
                yield {"type": "delta", "text": piece}
        except ProviderError as e:
            self.ai.store.audit("librarian.ask", plan.provider.label, plan.model, plan.external,
                                sorted({s["doc_id"] for s in plan.sources}), outcome="error", detail=str(e), ref=ref)
            chat["messages"].pop()
            self.ai.store.chat_save(chat)
            yield {"type": "error", "message": str(e),
                   "hint": "Nessun altro provider è stato usato al suo posto. Puoi riprovare o scegliere un altro modello."}
            return
        raw = "".join(parts)
        body, follow = split_followups(raw)
        body, used, invalid = verify_citations(body, len(plan.sources))
        msg = {"role": "assistant", "content": body, "at": now_iso(), "id": ref,
               "provider": plan.provider.label, "model": plan.model, "external": plan.external,
               "grounded": bool(plan.sources), "withheld": plan.withheld,
               "sources": [public_source(s, i) for i, s in enumerate(plan.sources, 1)],
               "cited": used, "invalid_citations": invalid, "followups": follow}
        chat["messages"].append(msg)
        self.ai.store.chat_save(chat)
        cited_docs = sorted({plan.sources[n - 1]["doc_id"] for n in used})
        self.ai.store.audit("librarian.ask", plan.provider.label, plan.model, plan.external,
                            sorted({s["doc_id"] for s in plan.sources}), outcome="ok",
                            detail=f"{len(plan.sources)} passaggi forniti, {len(cited_docs)} documenti citati"
                                   + (f", {len(invalid)} citazioni non valide rimosse" if invalid else ""), ref=ref)
        yield {"type": "done", "message": msg}
