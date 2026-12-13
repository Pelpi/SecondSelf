"""The orchestrator: one persistent queue, one worker, one model request at a time.

    Callimaco / schedule / owner → task queue (residents.db) → agent task (tasks.py)
        → deterministic tools over the index → (optional) the local model via AI.complete
        → validation (citations checked, sources attached) → proposals (Notice/Quest Board)
        → the owner reviews

Guarantees
- Persistent: jobs survive restarts; a job found RUNNING at start-up was interrupted and is
  queued again (attempt counted), never silently lost.
- Sequential: one worker thread; model calls also pass the provider semaphore
  (max_concurrency = 1), so the inhabitants never compete with each other for the GPU.
- Bounded: per-step timeout, at most 2 automatic retries, model calls per hour capped,
  scheduled model work skipped in quiet hours and only with a LOCAL provider.
- Courteous: while the owner is navigating the 3D castle, background model steps wait
  (up to two minutes) so rendering stays smooth.
- Cancellable: a cancelled job stops at its next step.
- No repeats: identical jobs for the same period/input are not queued twice.
"""
from __future__ import annotations

import hashlib
import json
import threading
import time
import traceback
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout
from datetime import date, datetime, timedelta
from typing import Any, Callable, Optional

from ..ai.providers import ProviderError
from ..ai.service import NotConfigured
from ..ai.store import now_iso
from . import agents
from .store import ResidentsSettings, ResidentsStore

MAX_ATTEMPTS = 3
INTERACTIVE_WAIT = 120        # seconds a background model step waits for the 3D view to go idle
INTERACTIVE_TTL = 20          # an "I'm navigating" hint lasts this long unless renewed


class Cancelled(Exception):
    pass


class Skip(Exception):
    """A job that has nothing to do (e.g. already done for this period)."""


def fingerprint(kind: str, period: Optional[str], params: dict) -> str:
    raw = json.dumps({"k": kind, "p": period, "a": params}, sort_keys=True, ensure_ascii=False)
    return hashlib.sha1(raw.encode()).hexdigest()[:20]


class Context:
    """What a task sees: the runtime's components, its job, and guarded helpers."""

    def __init__(self, orch: "Orchestrator", job: dict):
        self.orch = orch
        self.rt = orch.rt
        self.job = job
        self.store = orch.store
        self.settings = orch.settings.data
        self.model_used: Optional[str] = None
        self.model_reason: Optional[str] = None
        self.model_down: Optional[str] = None   # set when the model failed: the rest of the job goes without it

    # -- control ------------------------------------------------------------------------
    def check(self) -> None:
        if self.orch._cancel.get(self.job["id"]) or self.orch._cancel.get(self.job.get("parent") or ""):
            raise Cancelled()

    def progress(self, text: str) -> None:
        self.check()
        self.store.update_job(self.job["id"], progress={"text": text, "at": now_iso()})

    # -- model -------------------------------------------------------------------------
    def can_use_model(self) -> tuple[bool, str]:
        """Whether this job may call the model now, and why not."""
        if self.job.get("params", {}).get("no_model"):
            return False, "Richiesto senza modello."
        if self.model_down:
            return False, self.model_down
        try:
            p, model = self.rt.ai.route("fast")
        except NotConfigured:
            return False, "Nessun modello assegnato nelle impostazioni AI: lavoro solo con gli strumenti locali."
        background = self.job.get("trigger") != "manual"
        if background:
            if not p.local:
                return False, ("Il modello assegnato non è locale: il lavoro programmato non invia dati a servizi "
                               "esterni, quindi ho usato solo gli strumenti locali.")
            if not self.settings.get("use_model_in_background", True):
                return False, "Uso del modello nel lavoro programmato disattivato nelle impostazioni."
            if self.orch.in_quiet_hours():
                return False, "Ore di quiete: nessuna richiesta al modello."
        if self.orch.model_calls_last_hour() >= int(self.settings.get("max_model_jobs_per_hour", 12)):
            return False, "Limite orario di richieste al modello raggiunto: riprovo più tardi."
        if self.rt.ai.mode != "local" and not p.local and background:
            return False, "Modalità connessa: il lavoro programmato non usa provider esterni."
        return True, f"{p.label} · {model}"

    def guarded(self, fn: Callable, *args: Any, **kwargs: Any) -> Any:
        """Run one model-backed step: waits while the 3D view is busy, bounded by the timeout,
        one at a time (single-thread pool + the provider semaphore).

        Returns None when the model cannot be reached or does not answer in time: the deterministic
        part of the job is real work and is kept; `model_down` explains what was left out."""
        self.check()
        if self.model_down:
            return None
        if self.job.get("trigger") != "manual":
            self.orch.wait_for_idle(self)
        timeout = int(self.settings.get("job_timeout", 240))
        fut = self.orch._llm_pool.submit(fn, *args, **kwargs)
        try:
            res = fut.result(timeout=timeout)
        except FutureTimeout:
            self.model_down = (f"Il modello non ha risposto entro {timeout} secondi: "
                               "ho concluso il lavoro solo con gli strumenti locali.")
        except (ProviderError, OSError) as e:
            self.model_down = f"Modello non disponibile ({e}): ho concluso il lavoro solo con gli strumenti locali."
        if self.model_down:
            self.model_reason = self.model_down
            self.store.event(self.job["agent"], "model.unavailable", self.job["id"], self.model_down[:300])
            self.check()
            return None
        self.orch._model_calls.append(time.time())
        try:
            p, m = self.rt.ai.route("fast")
            self.model_used = f"{p.label} · {m}"
        except NotConfigured:
            pass
        self.check()
        return res

    def complete(self, operation: str, system: str, user: str, sources: list[dict],
                 schema: Optional[dict] = None, max_tokens: int = 900, affected: Optional[list[str]] = None) -> Optional[dict]:
        """One audited model call through the AI hub (privacy rules and audit log apply)."""
        return self.guarded(self.rt.ai.complete, "fast", f"abitanti.{operation}", system, user,
                            sources, False, schema, None, max_tokens, affected)


class Orchestrator:
    def __init__(self, rt: Any, store: ResidentsStore, settings: ResidentsSettings,
                 tasks: dict[str, Callable[[Context], dict]]):
        self.rt = rt
        self.store = store
        self.settings = settings
        self.tasks = dict(tasks)
        self._cancel: dict[str, bool] = {}
        self._wake = threading.Event()
        self._stop = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._llm_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="residents-llm")
        self._model_calls: list[float] = []
        self._interactive_until = 0.0
        self.current: Optional[str] = None
        self.scheduler: Optional[Callable[[], None]] = None
        self._last_tick = 0.0
        self._recover()

    # -- start-up ------------------------------------------------------------------------
    def _recover(self) -> None:
        for j in self.store.jobs(status="running", limit=500):
            self.store.update_job(j["id"], status="queued", started=None,
                                  progress={"text": "Ripreso dopo un'interruzione dell'applicazione.", "at": now_iso()})
            self.store.event(j["agent"], "job.resumed", j["id"], "Compito interrotto alla chiusura: rimesso in coda")

    # -- submission ----------------------------------------------------------------------
    def submit(self, agent: str, kind: str, params: Optional[dict] = None, description: str = "",
               priority: int = 5, trigger: str = "manual", parent: Optional[str] = None,
               period: Optional[str] = None, dedupe: bool = True) -> dict:
        if agent not in agents.AGENTS:
            raise ValueError(f"Abitante sconosciuto: {agent}")
        if kind not in self.tasks:
            raise ValueError(f"Compito sconosciuto: {kind}")
        params = params or {}
        fp = fingerprint(kind, period, params)
        if dedupe:
            existing = self.store.find_job(fp)
            if existing:
                return {**existing, "deduplicated": True}
        job = self.store.add_job(agent, kind, description or agents.TASK_LABELS.get(kind, kind), params,
                                 priority, trigger, parent, period, fp)
        self.store.event(agent, "job.queued", job["id"], f"{job['description']} ({trigger})")
        self._wake.set()
        return job

    def cancel(self, jid: str) -> dict:
        j = self.store.job(jid)
        if not j:
            raise KeyError(jid)
        if j["status"] == "queued":
            self.store.update_job(jid, status="cancelled", finished=now_iso())
        elif j["status"] == "running":
            self._cancel[jid] = True
        else:
            raise ValueError("Il compito è già concluso.")
        self.store.event("owner", "job.cancel", jid, j["description"])
        return self.store.job(jid)

    def retry(self, jid: str) -> dict:
        j = self.store.job(jid)
        if not j:
            raise KeyError(jid)
        if j["status"] not in ("failed", "cancelled"):
            raise ValueError("Si possono riprovare solo i compiti falliti o annullati.")
        self.store.update_job(jid, status="queued", error=None, attempts=0, started=None, finished=None,
                              progress={"text": "Rimesso in coda dal proprietario.", "at": now_iso()})
        self.store.event("owner", "job.retry", jid, j["description"])
        self._wake.set()
        return self.store.job(jid)

    # -- etiquette -----------------------------------------------------------------------
    def set_interactive(self, active: bool) -> None:
        self._interactive_until = time.time() + INTERACTIVE_TTL if active else 0.0

    @property
    def interactive(self) -> bool:
        return time.time() < self._interactive_until

    def wait_for_idle(self, ctx: Context) -> None:
        deadline = time.time() + INTERACTIVE_WAIT
        while self.interactive and time.time() < deadline:
            ctx.check()
            time.sleep(0.5)

    def in_quiet_hours(self, now: Optional[datetime] = None) -> bool:
        q = self.settings.data.get("quiet_hours") or []
        if len(q) != 2 or q[0] == q[1]:
            return False
        h = (now or datetime.now()).hour
        start, end = int(q[0]), int(q[1])
        return (start <= h or h < end) if start > end else (start <= h < end)

    def model_calls_last_hour(self) -> int:
        cutoff = time.time() - 3600
        self._model_calls = [t for t in self._model_calls if t >= cutoff]
        return len(self._model_calls)

    # -- execution -----------------------------------------------------------------------
    def execute(self, job: dict) -> dict:
        """Run one job to a terminal status (or back to the queue for a retry)."""
        jid = job["id"]
        self.current = jid
        attempts = (job.get("attempts") or 0) + 1
        self.store.update_job(jid, status="running", started=now_iso(), attempts=attempts, error=None)
        self.store.event(job["agent"], "job.started", jid, job["description"])
        ctx = Context(self, {**job, "attempts": attempts})
        try:
            result = self.tasks[job["kind"]](ctx) or {}
            status = "needs_review" if result.get("notices") else "completed"
            self.store.update_job(
                jid, status=status, finished=now_iso(), result=result,
                documents=result.get("documents", [])[:200], sources=result.get("sources", [])[:60],
                confidence=result.get("confidence"), model=ctx.model_used,
                progress={"text": result.get("summary", "Concluso."), "at": now_iso()})
            self.store.event(job["agent"], f"job.{status}", jid, result.get("summary", "")[:300])
        except Cancelled:
            self.store.update_job(jid, status="cancelled", finished=now_iso(),
                                  progress={"text": "Annullato dal proprietario.", "at": now_iso()})
            self.store.event(job["agent"], "job.cancelled", jid, job["description"])
        except Skip as e:
            self.store.update_job(jid, status="completed", finished=now_iso(),
                                  result={"summary": str(e), "documents": [], "sources": [], "skipped": True},
                                  progress={"text": str(e), "at": now_iso()})
        except Exception as e:  # noqa: BLE001 — a failing job must never stop the worker
            transient = isinstance(e, (ProviderError, TimeoutError, OSError))
            msg = str(e) or e.__class__.__name__
            if transient and attempts < MAX_ATTEMPTS:
                self.store.update_job(jid, status="queued", error=msg,
                                      progress={"text": f"Tentativo {attempts} non riuscito: riprovo.", "at": now_iso()})
                self.store.event(job["agent"], "job.retry", jid, msg[:300])
            else:
                self.store.update_job(jid, status="failed", finished=now_iso(), error=msg,
                                      model=ctx.model_used,
                                      progress={"text": "Non riuscito.", "at": now_iso()})
                self.store.event(job["agent"], "job.failed", jid, msg[:300])
                if not transient:
                    traceback.print_exc()
        finally:
            self._cancel.pop(jid, None)
            self.current = None
        return self.store.job(jid)

    def run_child(self, parent: Context, agent: str, kind: str, params: dict, description: str = "") -> dict:
        """A specialist's contribution inside a larger job (the Council): recorded as its own job."""
        parent.check()
        child = self.store.add_job(agent, kind, description or agents.TASK_LABELS.get(kind, kind), params,
                                   parent.job.get("priority", 5), parent.job.get("trigger", "manual"),
                                   parent.job["id"], parent.job.get("period"), None)
        self.store.event(agent, "job.queued", child["id"], f"{child['description']} (per il Consiglio)")
        done = self.execute(child)
        self.current = parent.job["id"]
        return done

    def run_pending(self, limit: int = 50) -> int:
        """Process queued jobs synchronously (tests, and the worker loop)."""
        n = 0
        while n < limit and not self._stop.is_set():
            job = self.store.next_job()
            if not job:
                break
            self.execute(job)
            n += 1
        return n

    # -- worker --------------------------------------------------------------------------
    def tick(self) -> None:
        if self.scheduler and time.time() - self._last_tick >= 60:
            self._last_tick = time.time()
            try:
                self.scheduler()
            except Exception:  # noqa: BLE001 — the schedule never stops the worker
                traceback.print_exc()

    def start(self) -> None:
        def loop():
            while not self._stop.is_set():
                self.tick()
                try:
                    self.run_pending(limit=1)
                except Exception:  # noqa: BLE001
                    traceback.print_exc()
                if self.store.next_job() is None:
                    self._wake.wait(5)
                    self._wake.clear()

        self._thread = threading.Thread(target=loop, name="castle-residents", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()
        for jid in list(self._cancel):
            self._cancel[jid] = True
        if self.current:
            self._cancel[self.current] = True
        self._llm_pool.shutdown(wait=False, cancel_futures=True)

    # -- state for the UI --------------------------------------------------------------------
    def status(self) -> dict:
        queued = self.store.rows("SELECT agent, count(*) n FROM jobs WHERE status='queued' GROUP BY agent")
        running = self.store.jobs(status="running", limit=5)
        model = None
        try:
            p, m = self.rt.ai.route("fast")
            model = {"provider": p.label, "model": m, "local": p.local}
        except NotConfigured:
            model = None
        return {"queued": {r["agent"]: r["n"] for r in queued}, "running": running,
                "interactive": self.interactive, "quiet_hours": self.in_quiet_hours(),
                "model": model, "model_calls_last_hour": self.model_calls_last_hour(),
                "worker": bool(self._thread and self._thread.is_alive())}


def period_of(kind: str, day: Optional[date] = None) -> str:
    d = day or date.today()
    if kind == "week":
        y, w, _ = d.isocalendar()
        return f"{y}-W{w:02d}"
    if kind == "month":
        return d.strftime("%Y-%m")
    return d.isoformat()


def previous(kind: str, day: Optional[date] = None) -> date:
    d = day or date.today()
    if kind == "week":
        return d - timedelta(days=7)
    if kind == "month":
        return d.replace(day=1) - timedelta(days=1)
    return d - timedelta(days=1)
