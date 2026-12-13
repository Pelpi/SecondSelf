"""A scripted stand-in for the providers' HTTP APIs (httpx.MockTransport).

It speaks just enough of the Anthropic, OpenAI, Gemini and Ollama wire formats to
exercise the adapters end to end, and records every request so tests can check
what left the application (and what did not).
"""
from __future__ import annotations

import json
import re

import httpx

from app.ai.embeddings import BUILTIN

ANSWER = ("Secondo la biblioteca stai lavorando a questo [1]. Una fonte inesistente [9] va rimossa.\n"
          "<<<SEGUITI>>> Quali decisioni ho preso? | Cosa manca?")


def _doc_text(body: str) -> str:
    m = re.search(r"<documento>\n(.*?)\n</documento>", body, re.S)
    return m.group(1) if m else ""


def _structured_reply(prompt: str, schema: dict | None) -> dict:
    props = (schema or {}).get("properties", {})
    if "memories" in props:
        text = _doc_text(prompt)
        first = re.split(r"(?<=[.!?])\s+", text.strip())[0] if text.strip() else ""
        ids = re.findall(r"id=(\S+)", prompt)
        rel = [{"memory_id": ids[0], "relation": "updates", "note": "test"}] if ids else []
        return {"memories": [
            {"content": "Il proprietario preferisce " + first[:60], "memory_type": "preference", "passage": first,
             "confidence": 0.8, "valid_from": None, "temporal": "current", "related": rel},
            {"content": "Ha vinto un premio Nobel", "memory_type": "fact", "passage": "frase che non esiste nel testo",
             "confidence": 0.9, "valid_from": None, "temporal": "current", "related": []},
        ]}
    if "rooms" in props:
        return {"rooms": [{"name": "Stanza degli album", "floor": 0, "kind": "library", "keywords": ["album", "disco"]},
                          {"name": "Archivio degli spartiti", "floor": 1, "kind": "archive", "keywords": ["spartit"]},
                          {"name": "", "floor": 9, "kind": "boh"}],
                "categories": ["Musica", "Inventata"], "tags": [], "reason": "Organizzazione per supporto."}
    if "relation" in props:
        return {"relation": "inspired_by", "direction": "a_to_b", "explanation": "Il passaggio A riprende B.", "confidence": 0.7}
    if "proposals" in props:   # the Inventor: one grounded proposal, one without citations (must be dropped)
        return {"proposals": [
            {"title": "Orto modulare con compost integrato", "kind": "esperimento", "why": "Unisce le fonti [1] e [2].",
             "known": "I moduli sono in larice [1].", "hypothesis": "Il compost potrebbe stare nel modulo.",
             "next_step": "Disegna un modulo di prova.", "citations": [1, 2]},
            {"title": "Proposta inventata", "why": "Nessuna fonte.", "next_step": "x", "citations": [42]}]}
    if "steps" in props:       # the Researcher's study path
        return {"steps": [{"title": "Rileggi le basi", "why": "Partire da [1].", "citations": [1]},
                          {"title": "Prova pratica", "why": "Applica [2].", "citations": [2, 99]}],
                "questions": ["Che cosa equilibra il compost?"], "missing": "Manca una nota sulle temperature."}
    if "tags" in props:
        return {"type": "knowledge", "category": "tipografia", "tags": ["tipografia", "design"], "reason": "test"}
    return {}


class FakeAPI:
    def __init__(self):
        self.requests: list[httpx.Request] = []
        self.fail_with: int | None = None

    def hosts(self) -> list[str]:
        return [r.url.host for r in self.requests]

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.fail_with:
            return httpx.Response(self.fail_with, json={"error": {"message": "simulated failure"}})
        path = request.url.path
        body = json.loads(request.content or b"{}") if request.content else {}
        text_in = json.dumps(body, ensure_ascii=False)

        # -- Anthropic
        if path.endswith("/v1/models") and request.url.host == "api.anthropic.com":
            return httpx.Response(200, json={"data": [{"id": "claude-test", "display_name": "Claude Test"}]})
        if path.endswith("/v1/messages"):
            if body.get("tools"):
                prompt = body["messages"][-1]["content"]
                return httpx.Response(200, json={"content": [{"type": "tool_use", "name": body["tools"][0]["name"],
                                                              "input": _structured_reply(prompt, body["tools"][0]["input_schema"])}]})
            if body.get("stream"):
                events = [{"type": "content_block_delta", "delta": {"type": "text_delta", "text": ANSWER[i:i + 20]}}
                          for i in range(0, len(ANSWER), 20)]
                sse = "".join(f"event: x\ndata: {json.dumps(e)}\n\n" for e in events)
                return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})
            return httpx.Response(200, json={"content": [{"type": "text", "text": "Sintesi della fonte [1]. Inventata [7]."}]})
        if path.endswith("/v1/messages/count_tokens"):
            return httpx.Response(200, json={"input_tokens": 42})

        # -- OpenAI / compatible
        if path.endswith("/models") and "generativelanguage" not in request.url.host:
            return httpx.Response(200, json={"data": [{"id": "gpt-test"}, {"id": "text-embedding-test"}]})
        if path.endswith("/chat/completions"):
            if body.get("stream"):
                sse = "".join(f"data: {json.dumps({'choices': [{'delta': {'content': ANSWER[i:i + 25]}}]})}\n\n"
                              for i in range(0, len(ANSWER), 25)) + "data: [DONE]\n\n"
                return httpx.Response(200, text=sse)
            if body.get("response_format"):
                schema = (body["response_format"].get("json_schema") or {}).get("schema") or (
                    {"properties": {"memories": {}}} if "memories" in text_in else None)
                reply = _structured_reply(body["messages"][-1]["content"], schema)
                return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(reply)}}]})
            return httpx.Response(200, json={"choices": [{"message": {"content": "Risposta [1]."}}]})
        if path.endswith("/embeddings"):
            vecs = BUILTIN.embed(body["input"])
            return httpx.Response(200, json={"data": [{"index": i, "embedding": v} for i, v in enumerate(vecs)]})

        # -- Gemini
        if "generativelanguage" in request.url.host:
            if path.endswith("/models"):
                return httpx.Response(200, json={"models": [
                    {"name": "models/gemini-test", "supportedGenerationMethods": ["generateContent", "countTokens"]},
                    {"name": "models/embedding-test", "supportedGenerationMethods": ["embedContent"]}]})
            if path.endswith(":streamGenerateContent"):
                sse = "".join(f"data: {json.dumps({'candidates': [{'content': {'parts': [{'text': ANSWER[i:i + 30]}]}}]})}\n\n"
                              for i in range(0, len(ANSWER), 30))
                return httpx.Response(200, text=sse)
            if path.endswith(":generateContent"):
                if body.get("generationConfig", {}).get("responseMimeType") == "application/json":
                    reply = _structured_reply(body["contents"][-1]["parts"][0]["text"], {"properties": {"memories": {}}})
                    return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": json.dumps(reply)}]}}]})
                return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "Ok [1]"}]}}]})
            if path.endswith(":batchEmbedContents"):
                vecs = BUILTIN.embed([r["content"]["parts"][0]["text"] for r in body["requests"]])
                return httpx.Response(200, json={"embeddings": [{"values": v} for v in vecs]})

        # -- Ollama
        if path == "/api/tags":
            return httpx.Response(200, json={"models": [{"name": "llama-test"}, {"name": "nomic-embed-text"}]})
        if path == "/api/chat":
            if body.get("format"):
                reply = _structured_reply(body["messages"][-1]["content"], body["format"])
                return httpx.Response(200, json={"message": {"content": json.dumps(reply)}, "done": True})
            if body.get("stream"):
                lines = "".join(json.dumps({"message": {"content": ANSWER[i:i + 15]}, "done": False}) + "\n"
                                for i in range(0, len(ANSWER), 15)) + json.dumps({"done": True}) + "\n"
                return httpx.Response(200, text=lines)
            return httpx.Response(200, json={"message": {"content": "Ok [1]"}})
        if path == "/api/embed":
            return httpx.Response(200, json={"embeddings": BUILTIN.embed(body["input"])})
        return httpx.Response(404, json={"error": f"unknown path {path} {text_in[:50]}"})
