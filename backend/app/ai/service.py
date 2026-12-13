"""The AI hub: provider registry, task routing, embedder, privacy guard, audit.

Every module that talks to a model goes through `AI.complete()` (or, for the
Librarian's streaming answers, `AI.prepare()` + the provider's stream), so the
privacy rules and the activity log are applied in exactly one place.
"""
from __future__ import annotations

import secrets as _secrets
import threading
from pathlib import Path
from typing import Any, Optional

from . import privacy
from .embeddings import BUILTIN, Embedder, ProviderEmbedder, describe
from .providers import CAPS, KINDS, Provider, ProviderError, build
from .retrieval import Retriever
from .store import AIConfig, AIStore, SecretStore, new_token

TASKS = {
    "chat": "Conversazione con il Bibliotecario",
    "fast": "Operazioni rapide (classificazione, tag, titoli)",
    "advanced": "Ragionamento e sintesi complesse",
    "embedding": "Embeddings per la ricerca semantica",
    "local": "Elaborazione privata offline",
}


class NotConfigured(Exception):
    """No provider/model is assigned to the requested task (HTTP 409)."""


class AI:
    def __init__(self, state_dir: Path, index, knowledge, vault):
        self.state_dir = state_dir
        self.index = index
        self.knowledge = knowledge
        self.vault = vault
        self.store = AIStore(state_dir / "ai.db")
        self.config = AIConfig(state_dir / "ai.json")
        self.secrets = SecretStore(state_dir)
        self.retriever = Retriever(self.store, index)
        self.sync_lock = threading.Lock()
        self.last_sync: dict[str, Any] = {}
        self.embed_error: Optional[str] = None

    # -- providers -------------------------------------------------------------------
    @property
    def mode(self) -> str:
        return self.config.data["mode"]

    def provider(self, pid: str) -> Provider:
        cfg = self.config.provider(pid)
        if not cfg:
            raise NotConfigured(f"Provider non trovato: {pid}")
        p = build(cfg, self.secrets.get(pid))
        p.generation = dict(self.config.data.get("generation") or {})
        return p

    def add_provider(self, kind: str, label: Optional[str], base_url: Optional[str], api_key: Optional[str]) -> dict:
        if kind not in KINDS:
            raise ValueError(f"Tipo di provider sconosciuto: {kind}")
        base = (base_url or KINDS[kind]["base_url"]).strip().rstrip("/")
        if not base.startswith(("http://", "https://")):
            raise ValueError("L'indirizzo del provider deve iniziare con http:// o https://")
        pid = f"{kind}-{_secrets.token_hex(3)}"
        cfg = {"id": pid, "kind": kind, "label": (label or KINDS[kind]["label"]).strip(), "base_url": base,
               "models": [], "status": "untested", "status_detail": ""}
        with self.config.lock:
            self.config.data["providers"].append(cfg)
            self.config.save()
        if api_key:
            self.secrets.set(pid, api_key.strip())
        return self.public_provider(cfg)

    def update_provider(self, pid: str, label: Optional[str] = None, base_url: Optional[str] = None,
                        api_key: Optional[str] = None, clear_key: bool = False) -> dict:
        cfg = self.config.provider(pid)
        if not cfg:
            raise NotConfigured(pid)
        with self.config.lock:
            if label:
                cfg["label"] = label.strip()
            if base_url:
                if not base_url.startswith(("http://", "https://")):
                    raise ValueError("L'indirizzo del provider deve iniziare con http:// o https://")
                cfg["base_url"] = base_url.strip().rstrip("/")
                cfg["status"] = "untested"
            self.config.save()
        if api_key:
            self.secrets.set(pid, api_key.strip())
            cfg["status"] = "untested"
            self.config.save()
        if clear_key:
            self.secrets.delete(pid)
        return self.public_provider(cfg)

    def remove_provider(self, pid: str) -> None:
        with self.config.lock:
            self.config.data["providers"] = [p for p in self.config.data["providers"] if p["id"] != pid]
            for task, route in list(self.config.data["tasks"].items()):
                if route and route.get("provider") == pid:
                    self.config.data["tasks"][task] = None
            if self.config.data["embedder"].startswith(pid + ":"):
                self.config.data["embedder"] = "builtin"
            self.config.save()
        self.secrets.delete(pid)

    def test_provider(self, pid: str) -> dict:
        """Connection test = model discovery. Sends no personal content."""
        cfg = self.config.provider(pid)
        if not cfg:
            raise NotConfigured(pid)
        p = self.provider(pid)
        try:
            models = [m.as_dict() for m in p.list_models()]
            cfg.update(models=models, status="ok", status_detail=f"{len(models)} modelli disponibili")
            outcome = "ok"
        except ProviderError as e:
            cfg.update(status="error", status_detail=str(e))
            outcome = "error"
        self.config.save()
        self.store.audit("provider.test", p.label, None, external=not p.local, outcome=outcome,
                         detail=cfg["status_detail"])
        return self.public_provider(cfg)

    def try_model(self, pid: str, model: str) -> dict:
        """Generation test with a fixed, non-personal prompt: shows that the model answers
        with text (not only with its reasoning) and how long it takes."""
        import time as _t
        if not self.config.provider(pid):
            raise NotConfigured(pid)
        p = self.provider(pid)
        t0 = _t.monotonic()
        try:
            text = p.chat([{"role": "user", "content": "Rispondi soltanto con la parola OK."}], model,
                          "Sei un test di funzionamento. Rispondi in una parola.", max_tokens=256, temperature=0.0)
            ok, detail = bool(text.strip()), ("" if text.strip() else "Il modello non ha restituito testo.")
        except ProviderError as e:
            text, ok, detail = "", False, str(e)
        ms = int((_t.monotonic() - t0) * 1000)
        self.store.audit("provider.try", p.label, None, external=not p.local, outcome="ok" if ok else "error",
                         detail=f"{model} {ms} ms")
        return {"ok": ok, "text": text.strip()[:200], "ms": ms, "detail": detail, "model": model,
                "generation": {k: v for k, v in (self.config.data.get("generation") or {}).items()}}

    def public_provider(self, cfg: dict) -> dict:
        """Provider as shown to the interface: never includes the key."""
        p = build(cfg, None)
        return {**{k: v for k, v in cfg.items()}, "local": p.local, "has_key": self.secrets.has(cfg["id"]),
                "needs_key": KINDS[cfg["kind"]]["needs_key"], "kind_label": KINDS[cfg["kind"]]["label"]}

    def set_task(self, task: str, provider: Optional[str], model: Optional[str]) -> None:
        if task not in TASKS:
            raise ValueError(f"Compito sconosciuto: {task}")
        with self.config.lock:
            if provider and model:
                if not self.config.provider(provider):
                    raise NotConfigured(provider)
                self.config.data["tasks"][task] = {"provider": provider, "model": model}
            else:
                self.config.data["tasks"][task] = None
            if task == "embedding":
                self.config.data["embedder"] = f"{provider}:{model}" if provider and model else "builtin"
            self.config.save()

    def route(self, task: str, override: Optional[dict] = None) -> tuple[Provider, str]:
        """Provider and model for a task. An explicit override wins; an unassigned
        fast/advanced task uses the chat model. Never switches provider on failure."""
        r = override if override and override.get("provider") and override.get("model") else None
        if not r:
            tasks = self.config.data["tasks"]
            if self.mode == "local" and tasks.get("local") and task != "embedding":
                r = tasks["local"]  # local mode prefers the model chosen for private work
            else:
                r = tasks.get(task) or (tasks.get("chat") if task in ("fast", "advanced") else None)
        if not r:
            raise NotConfigured(
                "Nessun modello assegnato a questo compito. Aggiungi un provider e scegli un modello "
                "nelle impostazioni AI.")
        return self.provider(r["provider"]), r["model"]

    # -- embedder ----------------------------------------------------------------------
    def embedder(self) -> Embedder:
        e = self.config.data.get("embedder") or "builtin"
        if e == "builtin":
            return BUILTIN
        pid, _, model = e.partition(":")
        try:
            return ProviderEmbedder(self.provider(pid), model)
        except NotConfigured:
            return BUILTIN

    def query_vector(self, q: str, approved: bool) -> Optional[list[float]]:
        """Embed a query. With an external embedder this sends the query text out."""
        emb = self.embedder()
        if not emb.local:
            privacy.authorize(self.mode, False, emb.label, "embedding della domanda", approved,
                              {"documents": [], "passages": 0, "characters": len(q),
                               "estimated_tokens": max(1, len(q) // 4), "note": "Solo il testo della domanda."})
        try:
            return emb.embed([q])[0]
        except ProviderError as e:
            self.embed_error = str(e)
            raise

    def sync(self, embed: bool = True) -> dict:
        """Bring chunks in line with the main index; embed automatically only locally."""
        if not self.sync_lock.acquire(blocking=False):
            return self.last_sync
        try:
            res = self.retriever.sync()
            emb = self.embedder()
            if embed and emb.local:
                try:
                    res["embedded"] = self.retriever.embed_pending(emb)
                    self.embed_error = None
                except ProviderError as e:
                    self.embed_error = str(e)
            self.last_sync = res
            return res
        finally:
            self.sync_lock.release()

    def embed_all(self, approved: bool) -> dict:
        """Explicit (re)indexing with the configured embedder."""
        self.retriever.sync()
        emb = self.embedder()
        todo = self.retriever.pending(emb)
        external = False
        if not emb.local:
            chars = sum(len(t["text"]) + len(t["context"]) for t in todo)
            external = privacy.authorize(self.mode, False, emb.label, "indicizzazione semantica", approved,
                                         {"documents": [], "passages": len(todo), "characters": chars,
                                          "estimated_tokens": chars // 4,
                                          "note": "Testo dei passaggi non ancora indicizzati, escluse le sezioni private."})
        excluded = set(self.config.data["excluded_sections"])
        if external and excluded:
            private_hashes = {r["chash"] for r in self.store.rows(
                "SELECT chash, path FROM chunks") if r["path"].split("/", 1)[0] in excluded}
            todo_count = len([t for t in todo if t["chash"] not in private_hashes])
        else:
            todo_count = len(todo)
        try:
            n = self._embed_scoped(emb, excluded if external else set())
            self.embed_error = None
            outcome = "ok"
        except ProviderError as e:
            self.embed_error = str(e)
            self.store.audit("index.embed", emb.label, getattr(emb, "model", None), external, outcome="error",
                             detail=str(e))
            raise
        self.store.audit("index.embed", emb.label, getattr(emb, "model", None), external, outcome=outcome,
                         detail=f"{n} passaggi indicizzati su {todo_count}")
        return {"embedded": n, **self.retriever.stats(emb)}

    def _embed_scoped(self, emb: Embedder, excluded: set[str]) -> int:
        personal = self._personal_paths() if excluded is not None and not emb.local else set()
        if not excluded and not personal:
            return self.retriever.embed_pending(emb)
        todo = [r for r in self.store.rows(
            "SELECT DISTINCT c.chash, c.context, c.text, c.path FROM chunks c LEFT JOIN vectors v "
            "ON v.chash=c.chash AND v.embedder=? WHERE v.chash IS NULL", (emb.id,))
            if r["path"].split("/", 1)[0] not in excluded and r["path"] not in personal]
        from .embeddings import to_blob
        for i in range(0, len(todo), 64):
            batch = todo[i:i + 64]
            vecs = emb.embed([f"{r['context']}\n{r['text']}" for r in batch])
            with self.store.lock:
                for r, v in zip(batch, vecs):
                    self.store.conn.execute("INSERT OR REPLACE INTO vectors VALUES (?,?,?,?)",
                                            (r["chash"], emb.id, len(v), to_blob(v)))
                self.store.conn.commit()
        return len(todo)

    # -- retrieval with privacy ------------------------------------------------------------
    def retrieve(self, q: str, k: int = 8, mode: str = "hybrid", filters: Optional[dict] = None,
                 approved: bool = False) -> list[dict]:
        emb = self.embedder()
        qvec = None
        if mode in ("hybrid", "semantic"):
            try:
                qvec = self.query_vector(q, approved)
            except ProviderError:
                if mode == "semantic":
                    raise
                emb, qvec = BUILTIN, None  # keyword part still works; builtin vectors used if present
        return self.retriever.search(q, k=k, mode=mode, filters=filters, embedder=emb, qvec=qvec)

    private_towers = None        # set by the runtime: slugs of the buildings marked private
    castle = None

    def _private_slugs(self) -> list[str]:
        slugs = {"personale"}
        if self.private_towers:
            try:
                slugs |= set(self.private_towers())
            except Exception:
                pass
        return sorted(slugs)

    def _personal_paths(self) -> set[str]:
        """Paths in the Torre Personale and in every building marked private, when the user
        keeps them away from external providers."""
        if not self.config.data.get("protect_personal_tower", True):
            return set()
        slugs = self._private_slugs()
        q = ",".join("?" * len(slugs))
        return {r["path"] for r in self.index._rows(f"SELECT path FROM documents WHERE tower IN ({q})", tuple(slugs))}

    def _mark_personal(self, sources: list[dict]) -> list[dict]:
        personal = self._personal_paths()
        if not personal:
            return sources
        slugs = self._private_slugs()
        ids = {r["id"] for r in self.index._rows(
            f"SELECT id FROM documents WHERE tower IN ({','.join('?' * len(slugs))})", tuple(slugs))}
        return [{**s, "private": True} if (s.get("path") in personal or s.get("doc_id") in ids) else s
                for s in sources]

    def scope(self, sources: list[dict], external: bool) -> tuple[list[dict], int]:
        if external:
            sources = self._mark_personal(sources)
        cap = self.config.data.get("connected_max_sources") if external else None
        return privacy.scope_sources(sources, external, self.config.data["excluded_sections"], cap)

    # -- one-shot model call ------------------------------------------------------------------
    def complete(self, task: str, operation: str, system: str, user: str, sources: Optional[list[dict]] = None,
                 approved: bool = False, schema: Optional[dict] = None, override: Optional[dict] = None,
                 max_tokens: int = 2048, affected: Optional[list[str]] = None) -> dict:
        """Guarded, audited, single model call. `user` must already contain the sources' text
        produced from the (scoped) `sources` list. Returns {text|data, provider, model, external, ref}."""
        p, model = self.route(task, override)
        sources = sources or []
        external = privacy.authorize(self.mode, p.local, p.label, operation, approved,
                                     privacy.preview_of(sources, len(user) - sum(len(s.get("text", "")) for s in sources)))
        if external:
            leaked = [s for s in self._mark_personal(sources)
                      if privacy.is_private(s, self.config.data["excluded_sections"])]
            if leaked:
                raise privacy.PrivacyError("Questa operazione includerebbe documenti privati o di sezioni escluse.")
        ref = new_token("op")
        try:
            if schema:
                data = p.structured([{"role": "user", "content": user}], model, schema, system=system,
                                    max_tokens=max_tokens)
                result: dict[str, Any] = {"data": data}
            else:
                result = {"text": p.chat([{"role": "user", "content": user}], model, system, max_tokens)}
        except ProviderError as e:
            self.store.audit(operation, p.label, model, external, sorted({s["doc_id"] for s in sources if "doc_id" in s}),
                             affected, outcome="error", detail=str(e), ref=ref)
            raise
        self.store.audit(operation, p.label, model, external, sorted({s["doc_id"] for s in sources if "doc_id" in s}),
                         affected, outcome="proposed" if schema else "ok", ref=ref)
        return {**result, "provider": p.label, "provider_id": p.pid, "model": model, "external": external, "ref": ref}

    # -- status ------------------------------------------------------------------------------------
    def status(self) -> dict:
        emb = self.embedder()
        chat = None
        try:
            p, m = self.route("chat")
            chat = {"provider": p.label, "provider_id": p.pid, "model": m, "local": p.local}
        except NotConfigured:
            chat = None
        return {
            "mode": self.mode, "mode_info": privacy.MODE_INFO, "modes": list(privacy.MODES),
            "providers": [self.public_provider(c) for c in self.config.data["providers"]],
            "kinds": {k: {"label": v["label"], "base_url": v["base_url"], "needs_key": v["needs_key"]} for k, v in KINDS.items()},
            "tasks": self.config.data["tasks"], "task_labels": TASKS, "capabilities": list(CAPS),
            "chat": chat,
            "embedder": describe(emb), "embed_error": self.embed_error,
            "index": self.retriever.stats(emb),
            "excluded_sections": self.config.data["excluded_sections"],
            "connected_max_sources": self.config.data["connected_max_sources"],
            "maintenance_ai": self.config.data["maintenance_ai"],
            "protect_personal_tower": self.config.data.get("protect_personal_tower", True),
            "generation": self.config.data.get("generation"),
            "secret_backend": self.secrets.backend,
            "external_enabled": self.mode != "local",
        }
