"""HTTP API of the intelligence layer (/api/ai/...).

Error mapping:
  403 PrivacyError      — not allowed in the current mode / data scope
  428 ApprovalRequired  — assisted mode: body contains `preview` of what would be sent
  409 NotConfigured     — no provider/model for the task
  502 ProviderError     — the provider failed; no other provider was tried
"""
from __future__ import annotations

import json
from typing import Any, Callable, Optional

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import JSONResponse, Response, StreamingResponse
from pydantic import BaseModel, Field

from ..knowledge import ConflictError, NotFound
from ..schema import Confidence, DocumentIn, KType
from ..storage import StorageError
from . import privacy
from .bridge import PRESETS, SECTIONS as BRIDGE_SECTIONS
from .memory import MEMORY_TYPES
from .providers import ProviderError
from .service import NotConfigured


class AIError(HTTPException):
    pass


def guarded(fn: Callable, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except privacy.ApprovalRequired as e:
        raise HTTPException(428, {"message": str(e), "preview": e.preview})
    except privacy.PrivacyError as e:
        raise HTTPException(403, str(e))
    except NotConfigured as e:
        raise HTTPException(409, str(e))
    except ProviderError as e:
        raise HTTPException(502, f"{e} Nessun altro provider è stato usato al suo posto.")
    except (NotFound, KeyError):
        raise HTTPException(404, "Elemento non trovato")
    except ConflictError as e:
        raise HTTPException(409, str(e))
    except (ValueError, StorageError) as e:
        raise HTTPException(400, str(e))


class Override(BaseModel):
    provider: Optional[str] = None
    model: Optional[str] = None


class ModeIn(BaseModel):
    mode: str


class SettingsIn(BaseModel):
    excluded_sections: Optional[list[str]] = None
    connected_max_sources: Optional[int] = Field(None, ge=1, le=60)
    maintenance_ai: Optional[bool] = None
    protect_personal_tower: Optional[bool] = None
    generation: Optional["GenerationIn"] = None


class GenerationIn(BaseModel):
    temperature: Optional[float] = Field(None, ge=0, le=2)
    num_ctx: Optional[int] = Field(None, ge=512, le=131072)
    keep_alive: Optional[str] = Field(None, pattern=r"^(-1|0|\d+[smh]?)$")
    num_predict: Optional[int] = Field(None, ge=16, le=32768)
    think: Optional[bool] = False
    max_concurrency: int = Field(1, ge=1, le=8)


SettingsIn.model_rebuild()


class TryIn(BaseModel):
    model: str = Field(..., min_length=1, max_length=200)


class ProviderIn(BaseModel):
    kind: str
    label: Optional[str] = None
    base_url: Optional[str] = None
    api_key: Optional[str] = None


class ProviderPatch(BaseModel):
    label: Optional[str] = None
    base_url: Optional[str] = None
    api_key: Optional[str] = None
    clear_key: bool = False


class TaskIn(BaseModel):
    provider: Optional[str] = None
    model: Optional[str] = None


class Approval(BaseModel):
    approved: bool = False
    override: Optional[Override] = None


class SearchIn(Approval):
    q: str
    mode: str = "hybrid"
    k: int = Field(10, ge=1, le=50)
    filters: dict[str, Any] = {}


class AskIn(Approval):
    chat_id: Optional[str] = None
    question: str = ""
    filters: dict[str, Any] = {}
    edit_index: Optional[int] = None
    regenerate: bool = False
    agent: Optional[str] = None      # an inhabitant of the castle, or "auto" (Callimaco may hand over)


class TitleIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)


class ExtractIn(Approval):
    doc_id: str


class AcceptMemoryIn(BaseModel):
    content: Optional[str] = None
    memory_type: Optional[str] = None
    title: Optional[str] = None
    valid_from: Optional[str] = None
    resolution: Optional[str] = None
    target: Optional[str] = None


class MergeIn(BaseModel):
    memory_id: str
    content: Optional[str] = None


class HistoricalIn(BaseModel):
    until: Optional[str] = None
    note: str = "Segnata come superata dal proprietario"


class ResolveIn(BaseModel):
    other: str


class SuggestIn(BaseModel):
    doc_id: Optional[str] = None


class RelAcceptIn(BaseModel):
    relation: Optional[str] = None


class SummarizeIn(Approval):
    kind: str
    target: str
    chronological: bool = False


class AnalyzeIn(Approval):
    analysis: str
    kind: str = "topic"
    target: str


class CompareIn(Approval):
    a: str
    b: str


class BriefIn(Approval):
    project_id: str


class OrganizeIn(Approval):
    doc_id: str


class StructurePlanIn(Approval):
    name: str = Field(..., min_length=1, max_length=80)
    description: str = Field("", max_length=500)
    building_type: str = "house"


class FieldsIn(BaseModel):
    fields: Optional[list[str]] = None


class SaveIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    text: str
    sources: list[dict] = []
    kind: str = "summary"


class ConvCommitIn(BaseModel):
    token: str
    indexes: list[int]
    allow_duplicates: bool = False
    tags: list[str] = []


class BridgeIn(BaseModel):
    goal: str = ""
    project_id: Optional[str] = None
    preset: str = "generic"
    budget: int = Field(4000, ge=300, le=200000)
    sections: Optional[list[str]] = None
    format: str = "markdown"
    include_private: bool = False
    include_outdated: bool = False
    include_unverified: bool = True


class BridgeSaveIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    content: str
    preset: str = "generic"


def _ov(o: Optional[Override]) -> Optional[dict]:
    return o.model_dump() if o else None


def build_router(get_rt: Callable) -> APIRouter:
    r = APIRouter(prefix="/api/ai")

    def ai():
        return get_rt().ai

    # -- status & settings ---------------------------------------------------------
    @r.get("/status")
    def status():
        return ai().status()

    @r.put("/mode")
    def set_mode(body: ModeIn):
        if body.mode not in privacy.MODES:
            raise HTTPException(400, "Modalità sconosciuta")
        a = ai()
        a.config.data["mode"] = body.mode
        a.config.save()
        a.store.audit("privacy.mode", detail=f"Modalità impostata: {body.mode}")
        return a.status()

    @r.put("/settings")
    def set_settings(body: SettingsIn):
        a = ai()
        if body.excluded_sections is not None:
            from ..schema import SECTIONS
            a.config.data["excluded_sections"] = [s for s in body.excluded_sections if s in SECTIONS]
        if body.connected_max_sources is not None:
            a.config.data["connected_max_sources"] = body.connected_max_sources
        if body.maintenance_ai is not None:
            a.config.data["maintenance_ai"] = body.maintenance_ai
        if body.protect_personal_tower is not None:
            a.config.data["protect_personal_tower"] = body.protect_personal_tower
            a.store.audit("privacy.personal_tower", detail="Torre Personale " + (
                "esclusa dai provider esterni" if body.protect_personal_tower else "inviabile ai provider esterni"))
        if body.generation is not None:
            a.config.data["generation"] = body.generation.model_dump()
        a.config.save()
        return a.status()

    @r.post("/providers", status_code=201)
    def add_provider(body: ProviderIn):
        return guarded(ai().add_provider, body.kind, body.label, body.base_url, body.api_key)

    @r.patch("/providers/{pid}")
    def patch_provider(pid: str, body: ProviderPatch):
        return guarded(ai().update_provider, pid, body.label, body.base_url, body.api_key, body.clear_key)

    @r.delete("/providers/{pid}")
    def delete_provider(pid: str):
        guarded(ai().remove_provider, pid)
        return {"ok": True}

    @r.post("/providers/{pid}/test")
    def test_provider(pid: str):
        return guarded(ai().test_provider, pid)

    @r.post("/providers/{pid}/try")
    def try_model(pid: str, body: TryIn):
        return guarded(ai().try_model, pid, body.model)

    @r.put("/tasks/{task}")
    def set_task(task: str, body: TaskIn):
        guarded(ai().set_task, task, body.provider, body.model)
        return ai().status()

    # -- index & search ---------------------------------------------------------------
    @r.post("/index/sync")
    def index_sync():
        res = ai().sync()
        return {**res, **ai().retriever.stats(ai().embedder())}

    @r.post("/index/rebuild")
    def index_rebuild():
        res = ai().retriever.rebuild()
        ai().sync()
        return {**res, **ai().retriever.stats(ai().embedder())}

    @r.post("/index/embed")
    def index_embed(body: Approval):
        return guarded(ai().embed_all, body.approved)

    @r.post("/search")
    def search(body: SearchIn):
        if body.mode not in ("hybrid", "semantic", "keyword"):
            raise HTTPException(400, "Modalità di ricerca sconosciuta")
        a = ai()
        a.sync(embed=a.embedder().local)
        hits = guarded(a.retrieve, body.q, body.k, body.mode, body.filters, body.approved)
        from .rag import public_source
        emb = a.embedder()
        return {"results": [public_source(h, i) for i, h in enumerate(hits, 1)],
                "embedder": {"label": emb.label, "local": emb.local, "semantic": not emb.id.startswith("builtin")}}

    # -- Librarian ---------------------------------------------------------------------
    @r.get("/chats")
    def chats():
        return ai().store.chat_list()

    @r.post("/chats", status_code=201)
    def new_chat():
        return get_rt().librarian.new_chat()

    @r.get("/chats/{cid}")
    def get_chat(cid: str):
        return guarded(get_rt().librarian.get_chat, cid)

    @r.patch("/chats/{cid}")
    def rename_chat(cid: str, body: TitleIn):
        chat = guarded(get_rt().librarian.get_chat, cid)
        chat["title"] = body.title
        ai().store.chat_save(chat)
        return chat

    @r.delete("/chats/{cid}")
    def delete_chat(cid: str):
        ai().store.chat_delete(cid)
        return {"ok": True}

    @r.post("/ask")
    def ask(body: AskIn):
        lib = get_rt().librarian
        ai().sync(embed=ai().embedder().local)
        plan = guarded(lib.prepare, body.chat_id, body.question, body.approved, _ov(body.override),
                       body.filters, body.edit_index, body.regenerate, agent=body.agent)

        def events():
            for ev in lib.run(plan):
                yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n"

        return StreamingResponse(events(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    # -- memory --------------------------------------------------------------------------
    @r.get("/memory")
    def memory():
        m = get_rt().memory
        return {"memories": m.memories(), "candidates": ai().store.candidates("memory"),
                "recent": ai().store.candidates("memory", status=None, limit=40),
                "unprocessed": m.unprocessed_documents(40),
                "types": {k: v[1] for k, v in MEMORY_TYPES.items()}}

    @r.post("/memory/extract")
    def memory_extract(body: ExtractIn):
        return guarded(get_rt().memory.extract, body.doc_id, body.approved, _ov(body.override))

    @r.post("/memory/candidates/{cid}/accept")
    def memory_accept(cid: str, body: AcceptMemoryIn):
        return guarded(get_rt().memory.accept, cid, body.content, body.memory_type, body.title, body.valid_from,
                       body.resolution, body.target)

    @r.post("/memory/candidates/{cid}/reject")
    def memory_reject(cid: str):
        guarded(get_rt().memory.reject, cid)
        return {"ok": True}

    @r.post("/memory/candidates/{cid}/merge")
    def memory_merge(cid: str, body: MergeIn):
        return guarded(get_rt().memory.merge, cid, body.memory_id, body.content)

    @r.post("/memory/{mid}/historical")
    def memory_historical(mid: str, body: HistoricalIn):
        return guarded(get_rt().memory.mark_historical, mid, body.until, None, body.note)

    @r.post("/memory/{mid}/current")
    def memory_current(mid: str):
        return guarded(get_rt().memory.restore_current, mid)

    @r.post("/memory/{mid}/resolve")
    def memory_resolve(mid: str, body: ResolveIn):
        return guarded(get_rt().memory.resolve_conflict, mid, body.other)

    # -- relations & graph ------------------------------------------------------------------
    @r.get("/relations")
    def relations():
        return {"candidates": ai().store.candidates("relation")}

    @r.post("/relations/suggest")
    def relations_suggest(body: SuggestIn):
        return guarded(get_rt().relations.suggest, body.doc_id)

    @r.post("/relations/{cid}/review")
    def relations_review(cid: str, body: Approval):
        return guarded(get_rt().relations.review, cid, body.approved, _ov(body.override))

    @r.post("/relations/{cid}/accept")
    def relations_accept(cid: str, body: RelAcceptIn):
        return guarded(get_rt().relations.accept, cid, body.relation)

    @r.post("/relations/{cid}/reject")
    def relations_reject(cid: str):
        guarded(get_rt().relations.reject, cid)
        return {"ok": True}

    @r.get("/graph/neighbourhood/{doc_id}")
    def neighbourhood(doc_id: str, depth: int = 2):
        return guarded(get_rt().relations.neighbourhood, doc_id, max(1, min(depth, 4)))

    @r.get("/graph/bridges")
    def bridges():
        return get_rt().relations.bridges()

    @r.get("/graph/cross")
    def cross(a: str, b: str):
        return get_rt().relations.cross(a.split(","), b.split(","))

    @r.get("/graph/ideas-projects")
    def ideas_projects():
        return get_rt().relations.ideas_to_projects()

    @r.get("/graph/topics")
    def topics():
        return get_rt().relations.topics_across_projects()

    # -- operations --------------------------------------------------------------------------
    @r.post("/ops/summarize")
    def summarize(body: SummarizeIn):
        return guarded(get_rt().ops.summarize, body.kind, body.target, body.chronological, body.approved, _ov(body.override))

    @r.post("/ops/analyze")
    def analyze(body: AnalyzeIn):
        return guarded(get_rt().ops.analyze, body.analysis, body.kind, body.target, body.approved, _ov(body.override))

    @r.post("/ops/compare")
    def compare(body: CompareIn):
        return guarded(get_rt().ops.compare, body.a, body.b, body.approved, _ov(body.override))

    @r.post("/ops/brief")
    def brief(body: BriefIn):
        return guarded(get_rt().ops.project_brief, body.project_id, body.approved, _ov(body.override))

    @r.post("/ops/organize")
    def organize(body: OrganizeIn):
        return guarded(get_rt().ops.organize, body.doc_id, body.approved, _ov(body.override))

    @r.post("/ops/castle/organize")
    def castle_organize(body: StructurePlanIn):
        return guarded(get_rt().ops.organize_structure, body.name, body.description, body.building_type,
                       body.approved, _ov(body.override))

    @r.get("/ops/organize")
    def organize_list():
        return {"candidates": ai().store.candidates("organize")}

    @r.post("/ops/organize/{cid}/accept")
    def organize_accept(cid: str, body: FieldsIn):
        return guarded(get_rt().ops.accept_organize, cid, body.fields)

    @r.post("/ops/organize/{cid}/reject")
    def organize_reject(cid: str):
        guarded(get_rt().ops.reject, cid)
        return {"ok": True}

    @r.post("/ops/save", status_code=201)
    def save_result(body: SaveIn):
        return guarded(get_rt().ops.save_result, body.title, body.text, body.sources, body.kind)

    # -- conversations ---------------------------------------------------------------------------
    @r.post("/conversations/preview")
    async def conv_preview(file: UploadFile = File(...)):
        raw = await file.read()
        if len(raw) > 200 * 1024 * 1024:
            raise HTTPException(413, "File troppo grande (massimo 200 MB).")
        return guarded(get_rt().conversations.preview, file.filename or "conversazioni.json", raw)

    @r.get("/conversations/{token}/{index}")
    def conv_detail(token: str, index: int):
        return guarded(get_rt().conversations.detail, token, index)

    @r.post("/conversations/commit")
    def conv_commit(body: ConvCommitIn):
        res = guarded(get_rt().conversations.commit, body.token, body.indexes, body.allow_duplicates, body.tags)
        ai().store.audit("import.conversazioni", detail=f"{len(res['created'])} conversazioni importate",
                         affected=[c["id"] for c in res["created"]])
        return res

    @r.delete("/conversations/{token}")
    def conv_discard(token: str):
        get_rt().conversations.discard(token)
        return {"ok": True}

    # -- Context Bridge -----------------------------------------------------------------------------
    @r.get("/bridge/options")
    def bridge_options():
        return {"presets": PRESETS, "sections": BRIDGE_SECTIONS, "formats": ["markdown", "text", "json"]}

    def _bridge(body: BridgeIn) -> dict:
        ai().sync(embed=ai().embedder().local)
        res = get_rt().bridge.build(body.goal, body.project_id, body.preset, body.budget, body.sections, body.format,
                                    body.include_private, body.include_outdated, body.include_unverified)
        ai().store.audit("context_bridge.genera", detail=f"{res['documents']} documenti, ~{res['estimated_tokens']} token",
                         sources=sorted({i["doc_id"] for i in res["items"]}))
        return res

    @r.post("/bridge")
    def bridge(body: BridgeIn):
        return guarded(_bridge, body)

    @r.post("/bridge/zip")
    def bridge_zip(body: BridgeIn):
        res = guarded(_bridge, body)
        data = get_rt().bridge.zip_files(res["files"])
        return Response(data, media_type="application/zip",
                        headers={"Content-Disposition": f'attachment; filename="contesto-{res["preset"]}.zip"'})

    @r.post("/bridge/save", status_code=201)
    def bridge_save(body: BridgeSaveIn):
        return guarded(get_rt().knowledge.create, DocumentIn(
            title=body.title, type=KType.system, section="14_AI_CONTEXT", subfolder="pacchetti",
            source="context_bridge", confidence=Confidence.confirmed, tags=["contesto-ai", body.preset],
            body=body.content))

    # -- maintenance & audit --------------------------------------------------------------------------
    @r.get("/maintenance")
    def maintenance():
        ai().sync()
        return get_rt().maintenance.findings()

    @r.get("/audit")
    def audit(limit: int = 200):
        return ai().store.audit_list(max(1, min(limit, 1000)))

    @r.delete("/audit")
    def audit_clear():
        ai().store.audit_clear()
        return {"ok": True}

    return r


def approval_json(e: privacy.ApprovalRequired) -> JSONResponse:
    return JSONResponse({"detail": {"message": str(e), "preview": e.preview}}, status_code=428)
