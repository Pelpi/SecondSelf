"""THE LIVING CASTLE — the inhabitants: agents, their persistent queue, the Council, the boards.

Everything here is derived, per device, in the STATE folder (residents.db, residents.json):
nothing is synchronised and no schema of the vault or of the index is changed.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, Optional

from . import agents
from .council import council, make_scheduler
from .queue import Orchestrator
from .store import ResidentsSettings, ResidentsStore
from .tasks import archive_review, chronicle, deepen, invent, map_connections, research_gaps

TASKS = {"archive_review": archive_review, "map_connections": map_connections, "invent": invent,
         "chronicle": chronicle, "research_gaps": research_gaps, "council": council, "deepen": deepen}


class Residents:
    def __init__(self, rt: Any, state_dir: Path):
        self.rt = rt
        self.store = ResidentsStore(state_dir / "residents.db")
        self.settings = ResidentsSettings(state_dir / "residents.json")
        self.orch = Orchestrator(rt, self.store, self.settings, TASKS)
        self.scheduler = make_scheduler(rt, self.orch)
        self.orch.scheduler = self.scheduler
        lib = rt.librarian
        lib.persona = self.persona
        lib.role_context = self.role_context
        lib.delegate = agents.delegate

    def start(self) -> None:
        self.orch.start()

    def stop(self) -> None:
        self.orch.stop()

    # -- for the Librarian (talking to an inhabitant) --------------------------------------------
    @staticmethod
    def persona(agent_id: Optional[str]) -> Optional[dict]:
        if not agent_id or agent_id not in agents.AGENTS:
            return None
        a = agents.AGENTS[agent_id]
        return {"id": agent_id, "name": a["name"], "title": a["title"], "prompt": agents.system_prompt(agent_id)}

    def role_context(self, agent_id: str, local: bool) -> str:
        """The inhabitant's own latest work (titles and reasons only) so it can talk about it."""
        a = agents.AGENTS[agent_id]
        lines = [f"Ruolo: {a['role']}. Luogo di lavoro: {a['place']['label']}.",
                 "Strumenti: " + "; ".join(a["skills"]) + "."]
        job = next((j for j in self.store.jobs(agent=agent_id, limit=10)
                    if j["status"] in ("completed", "needs_review") and j.get("result")), None)
        if job:
            res = job["result"]
            private = self.rt.castle.private_slugs() if not local else set()
            lines.append(f"Ultimo lavoro ({str(job.get('finished') or '')[:16]}): {res.get('summary', '')}")
            for sec in (res.get("sections") or [])[:4]:
                items = [i for i in sec.get("items", [])
                         if not any(d.get("tower") in private for d in i.get("documents", []))][:4]
                if items:
                    lines.append(f"- {sec['title']}: " + "; ".join(f"{i['title']} ({i.get('why', '')[:90]})" for i in items))
        else:
            lines.append("Non hai ancora svolto compiti registrati.")
        return "\n".join(lines)
