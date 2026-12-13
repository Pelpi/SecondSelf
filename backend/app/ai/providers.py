"""Provider adapters behind one interface.

All adapters talk to the providers' official HTTP APIs with httpx (no SDKs are
required, which keeps the installation small and the behaviour identical across
platforms). Each adapter declares what it can do; callers ask for capabilities
instead of assuming every model can do everything.

Errors are raised as ProviderError with a message safe to show the user: it never
contains the API key (keys travel in headers, never in URLs) nor the prompt.
There is no automatic fallback to another provider anywhere in this module.
"""
from __future__ import annotations

import json
import threading
import re
from dataclasses import dataclass, field
from typing import Any, Callable, Iterator, Optional
from urllib.parse import urlparse

import httpx

TIMEOUT = httpx.Timeout(120.0, connect=10.0)

# Tests (and only tests) replace this to intercept every request.
TRANSPORT: Optional[httpx.BaseTransport] = None
# Every request is announced here before it leaves (privacy tests count them).
REQUEST_HOOKS: list[Callable[[str, str], None]] = []

KINDS = {
    "anthropic": {"label": "Anthropic Claude", "base_url": "https://api.anthropic.com", "needs_key": True},
    "openai": {"label": "OpenAI", "base_url": "https://api.openai.com/v1", "needs_key": True},
    "gemini": {"label": "Google Gemini", "base_url": "https://generativelanguage.googleapis.com/v1beta", "needs_key": True},
    "openai_compatible": {"label": "API compatibile OpenAI", "base_url": "http://127.0.0.1:1234/v1", "needs_key": False},
    "ollama": {"label": "Ollama (locale)", "base_url": "http://127.0.0.1:11434", "needs_key": False},
}

CAPS = ("chat", "stream", "structured", "embeddings", "token_count")


class ProviderError(Exception):
    def __init__(self, message: str, status: Optional[int] = None):
        super().__init__(message)
        self.status = status


@dataclass
class ModelInfo:
    name: str
    label: str = ""
    capabilities: list[str] = field(default_factory=list)

    def as_dict(self) -> dict:
        return {"name": self.name, "label": self.label or self.name, "capabilities": self.capabilities}


def is_local_url(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return host in ("localhost", "127.0.0.1", "::1") or host.endswith(".localhost")


def _explain(status: int, body: str) -> str:
    msg = ""
    try:
        j = json.loads(body)
        err = j.get("error") if isinstance(j, dict) else None
        if isinstance(err, dict):
            msg = str(err.get("message") or "")
        elif isinstance(err, str):
            msg = err
    except (ValueError, AttributeError):
        msg = ""
    msg = re.sub(r"(sk|key|AIza)[-_A-Za-z0-9]{8,}", "[chiave nascosta]", msg)[:300]
    base = {401: "Chiave API non valida o mancante.", 403: "Accesso negato dal provider.",
            404: "Modello o endpoint non trovato.", 429: "Limite di richieste o di credito raggiunto.",
            400: "Richiesta rifiutata dal provider."}.get(status, f"Errore del provider (HTTP {status}).")
    return f"{base} {msg}".strip()


def extract_json(text: str) -> Any:
    """Parse the first JSON object/array in a model reply (tolerates code fences)."""
    t = text.strip()
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", t)
    try:
        return json.loads(t)
    except ValueError:
        pass
    for open_, close in (("{", "}"), ("[", "]")):
        s, e = t.find(open_), t.rfind(close)
        if s != -1 and e > s:
            try:
                return json.loads(t[s:e + 1])
            except ValueError:
                continue
    raise ProviderError("Il modello non ha restituito un JSON valido.")


class Provider:
    kind = "base"
    native_structured = False

    def __init__(self, pid: str, base_url: Optional[str] = None, api_key: Optional[str] = None,
                 label: Optional[str] = None):
        self.pid = pid
        self.base_url = (base_url or KINDS[self.kind]["base_url"]).rstrip("/")
        self.api_key = api_key
        self.label = label or KINDS[self.kind]["label"]

    # -- properties --------------------------------------------------------------
    @property
    def local(self) -> bool:
        """True when requests never leave this computer."""
        return is_local_url(self.base_url)

    def headers(self) -> dict:
        return {}

    # -- HTTP --------------------------------------------------------------------
    def _client(self) -> httpx.Client:
        return httpx.Client(timeout=TIMEOUT, transport=TRANSPORT, headers=self.headers())

    def _announce(self, method: str, url: str) -> None:
        for hook in REQUEST_HOOKS:
            hook(method, url)

    def _request(self, method: str, path: str, payload: Optional[dict] = None) -> Any:
        url = self.base_url + path
        self._announce(method, url)
        try:
            with self._client() as c:
                r = c.request(method, url, json=payload)
        except httpx.HTTPError as e:
            raise ProviderError(f"Impossibile contattare {self.label}: {type(e).__name__}.")
        if r.status_code >= 400:
            raise ProviderError(_explain(r.status_code, r.text), r.status_code)
        try:
            return r.json()
        except ValueError:
            raise ProviderError(f"Risposta non valida da {self.label}.")

    def _stream_lines(self, path: str, payload: dict) -> Iterator[str]:
        url = self.base_url + path
        self._announce("POST", url)
        try:
            with self._client() as c, c.stream("POST", url, json=payload) as r:
                if r.status_code >= 400:
                    r.read()
                    raise ProviderError(_explain(r.status_code, r.text), r.status_code)
                for line in r.iter_lines():
                    if line:
                        yield line
        except httpx.HTTPError as e:
            raise ProviderError(f"Connessione con {self.label} interrotta: {type(e).__name__}.")

    @staticmethod
    def _sse_data(lines: Iterator[str]) -> Iterator[dict]:
        for line in lines:
            if not line.startswith("data:"):
                continue
            data = line[5:].strip()
            if not data or data == "[DONE]":
                continue
            try:
                yield json.loads(data)
            except ValueError:
                continue

    # -- interface ---------------------------------------------------------------
    def list_models(self) -> list[ModelInfo]:
        raise NotImplementedError

    def chat(self, messages: list[dict], model: str, system: str = "", max_tokens: int = 2048,
             temperature: float = 0.3) -> str:
        return "".join(self.stream(messages, model, system, max_tokens, temperature))

    def stream(self, messages: list[dict], model: str, system: str = "", max_tokens: int = 2048,
               temperature: float = 0.3) -> Iterator[str]:
        raise NotImplementedError

    def structured(self, messages: list[dict], model: str, schema: dict, name: str = "result",
                   system: str = "", max_tokens: int = 4096) -> Any:
        """Generic fallback: ask for JSON matching the schema and parse it."""
        instr = ("Rispondi esclusivamente con un oggetto JSON valido conforme a questo JSON Schema, "
                 "senza testo prima o dopo:\n" + json.dumps(schema, ensure_ascii=False))
        sys = f"{system}\n\n{instr}".strip()
        return extract_json(self.chat(messages, model, sys, max_tokens, temperature=0.0))

    def embed(self, texts: list[str], model: str) -> list[list[float]]:
        raise ProviderError(f"{self.label} non offre embeddings.")

    def count_tokens(self, messages: list[dict], model: str, system: str = "") -> Optional[int]:
        return None


class Anthropic(Provider):
    kind = "anthropic"
    native_structured = True
    VERSION = "2023-06-01"

    def headers(self) -> dict:
        return {"x-api-key": self.api_key or "", "anthropic-version": self.VERSION, "content-type": "application/json"}

    def list_models(self) -> list[ModelInfo]:
        data = self._request("GET", "/v1/models?limit=100")
        return [ModelInfo(m["id"], m.get("display_name") or m["id"], ["chat", "stream", "structured", "token_count"])
                for m in data.get("data", [])]

    def _payload(self, messages, model, system, max_tokens, temperature, stream=False) -> dict:
        p: dict[str, Any] = {"model": model, "max_tokens": max_tokens, "messages": messages,
                             "temperature": temperature}
        if system:
            p["system"] = system
        if stream:
            p["stream"] = True
        return p

    def chat(self, messages, model, system="", max_tokens=2048, temperature=0.3) -> str:
        data = self._request("POST", "/v1/messages", self._payload(messages, model, system, max_tokens, temperature))
        return "".join(b.get("text", "") for b in data.get("content", []) if b.get("type") == "text")

    def stream(self, messages, model, system="", max_tokens=2048, temperature=0.3) -> Iterator[str]:
        for ev in self._sse_data(self._stream_lines(
                "/v1/messages", self._payload(messages, model, system, max_tokens, temperature, True))):
            if ev.get("type") == "content_block_delta" and ev.get("delta", {}).get("type") == "text_delta":
                yield ev["delta"].get("text", "")
            elif ev.get("type") == "error":
                raise ProviderError(_explain(500, json.dumps(ev)))

    def structured(self, messages, model, schema, name="result", system="", max_tokens=4096) -> Any:
        p = self._payload(messages, model, system, max_tokens, 0.0)
        p["tools"] = [{"name": name, "description": "Restituisci il risultato strutturato.", "input_schema": schema}]
        p["tool_choice"] = {"type": "tool", "name": name}
        data = self._request("POST", "/v1/messages", p)
        for b in data.get("content", []):
            if b.get("type") == "tool_use":
                return b.get("input")
        raise ProviderError("Il modello non ha restituito un risultato strutturato.")

    def count_tokens(self, messages, model, system="") -> Optional[int]:
        p: dict[str, Any] = {"model": model, "messages": messages}
        if system:
            p["system"] = system
        return int(self._request("POST", "/v1/messages/count_tokens", p).get("input_tokens", 0))


class OpenAI(Provider):
    kind = "openai"
    native_structured = True
    max_tokens_key = "max_completion_tokens"

    def headers(self) -> dict:
        h = {"content-type": "application/json"}
        if self.api_key:
            h["authorization"] = f"Bearer {self.api_key}"
        return h

    def list_models(self) -> list[ModelInfo]:
        data = self._request("GET", "/models")
        out = []
        for m in data.get("data", []):
            name = m.get("id", "")
            if "embed" in name:
                caps = ["embeddings"]
            elif any(x in name for x in ("whisper", "tts", "dall-e", "moderation", "image", "audio", "realtime", "transcribe")):
                continue
            else:
                caps = ["chat", "stream", "structured"]
            out.append(ModelInfo(name, name, caps))
        return sorted(out, key=lambda m: m.name)

    def _payload(self, messages, model, system, max_tokens, temperature, stream=False) -> dict:
        msgs = ([{"role": "system", "content": system}] if system else []) + messages
        p: dict[str, Any] = {"model": model, "messages": msgs, self.max_tokens_key: max_tokens}
        if temperature is not None and self.kind != "openai":
            p["temperature"] = temperature  # several current OpenAI models reject custom temperature
        if stream:
            p["stream"] = True
        return p

    def chat(self, messages, model, system="", max_tokens=2048, temperature=0.3) -> str:
        data = self._request("POST", "/chat/completions", self._payload(messages, model, system, max_tokens, temperature))
        try:
            return data["choices"][0]["message"].get("content") or ""
        except (KeyError, IndexError):
            raise ProviderError("Risposta vuota dal modello.")

    def stream(self, messages, model, system="", max_tokens=2048, temperature=0.3) -> Iterator[str]:
        for ev in self._sse_data(self._stream_lines(
                "/chat/completions", self._payload(messages, model, system, max_tokens, temperature, True))):
            for ch in ev.get("choices", []):
                piece = (ch.get("delta") or {}).get("content")
                if piece:
                    yield piece

    def structured(self, messages, model, schema, name="result", system="", max_tokens=4096) -> Any:
        p = self._payload(messages, model, system, max_tokens, 0.0)
        if self.kind == "openai":
            p["response_format"] = {"type": "json_schema", "json_schema": {"name": name, "schema": schema, "strict": False}}
        else:
            p["response_format"] = {"type": "json_object"}
            p["messages"][0:0] = [{"role": "system", "content": "Rispondi solo con JSON conforme a: " + json.dumps(schema)}]
        data = self._request("POST", "/chat/completions", p)
        try:
            return extract_json(data["choices"][0]["message"].get("content") or "")
        except (KeyError, IndexError):
            raise ProviderError("Risposta vuota dal modello.")

    def embed(self, texts, model) -> list[list[float]]:
        data = self._request("POST", "/embeddings", {"model": model, "input": texts})
        items = sorted(data.get("data", []), key=lambda d: d.get("index", 0))
        return [d["embedding"] for d in items]


class OpenAICompatible(OpenAI):
    kind = "openai_compatible"
    native_structured = False
    max_tokens_key = "max_tokens"

    def list_models(self) -> list[ModelInfo]:
        data = self._request("GET", "/models")
        out = []
        for m in data.get("data", []):
            name = m.get("id", "")
            caps = ["embeddings"] if "embed" in name.lower() else ["chat", "stream", "structured"]
            out.append(ModelInfo(name, name, caps))
        return out


class Gemini(Provider):
    kind = "gemini"
    native_structured = True

    def headers(self) -> dict:
        return {"x-goog-api-key": self.api_key or "", "content-type": "application/json"}

    def list_models(self) -> list[ModelInfo]:
        data = self._request("GET", "/models?pageSize=200")
        out = []
        for m in data.get("models", []):
            methods = m.get("supportedGenerationMethods", [])
            caps = []
            if "generateContent" in methods:
                caps += ["chat", "structured", "token_count"]
            if "streamGenerateContent" in methods or "generateContent" in methods:
                caps.append("stream")
            if "embedContent" in methods or "batchEmbedContents" in methods:
                caps.append("embeddings")
            if caps:
                name = m["name"].split("/", 1)[-1]
                out.append(ModelInfo(name, m.get("displayName") or name, caps))
        return out

    @staticmethod
    def _contents(messages: list[dict]) -> list[dict]:
        return [{"role": "model" if m["role"] == "assistant" else "user", "parts": [{"text": m["content"]}]}
                for m in messages]

    def _payload(self, messages, system, max_tokens, temperature, mime: Optional[str] = None) -> dict:
        cfg: dict[str, Any] = {"maxOutputTokens": max_tokens, "temperature": temperature}
        if mime:
            cfg["responseMimeType"] = mime
        p: dict[str, Any] = {"contents": self._contents(messages), "generationConfig": cfg}
        if system:
            p["systemInstruction"] = {"parts": [{"text": system}]}
        return p

    @staticmethod
    def _text(data: dict) -> str:
        out = []
        for c in data.get("candidates", [])[:1]:
            for part in (c.get("content") or {}).get("parts", []):
                out.append(part.get("text", ""))
        return "".join(out)

    def chat(self, messages, model, system="", max_tokens=2048, temperature=0.3) -> str:
        return self._text(self._request("POST", f"/models/{model}:generateContent",
                                        self._payload(messages, system, max_tokens, temperature)))

    def stream(self, messages, model, system="", max_tokens=2048, temperature=0.3) -> Iterator[str]:
        for ev in self._sse_data(self._stream_lines(f"/models/{model}:streamGenerateContent?alt=sse",
                                                    self._payload(messages, system, max_tokens, temperature))):
            piece = self._text(ev)
            if piece:
                yield piece

    def structured(self, messages, model, schema, name="result", system="", max_tokens=4096) -> Any:
        sys = (system + "\n\nRispondi solo con JSON conforme a questo JSON Schema:\n" + json.dumps(schema, ensure_ascii=False)).strip()
        data = self._request("POST", f"/models/{model}:generateContent",
                             self._payload(messages, sys, max_tokens, 0.0, "application/json"))
        return extract_json(self._text(data))

    def embed(self, texts, model) -> list[list[float]]:
        reqs = [{"model": f"models/{model}", "content": {"parts": [{"text": t}]}} for t in texts]
        data = self._request("POST", f"/models/{model}:batchEmbedContents", {"requests": reqs})
        return [e["values"] for e in data.get("embeddings", [])]

    def count_tokens(self, messages, model, system="") -> Optional[int]:
        data = self._request("POST", f"/models/{model}:countTokens", {"contents": self._contents(messages)})
        return int(data.get("totalTokens", 0))


_SLOTS: dict[int, threading.BoundedSemaphore] = {}
_SLOTS_LOCK = threading.Lock()


def _slot(n: int) -> threading.BoundedSemaphore:
    """Shared limit on concurrent local generations (protects RAM/VRAM on modest machines)."""
    n = max(1, min(int(n or 1), 8))
    with _SLOTS_LOCK:
        if n not in _SLOTS:
            _SLOTS[n] = threading.BoundedSemaphore(n)
        return _SLOTS[n]


_THINK_BLOCK = re.compile(r"<think>.*?(</think>|$)", re.S)


def strip_thinking(text: str) -> str:
    """Remove a reasoning block some models write inline (``<think>…</think>``)."""
    return _THINK_BLOCK.sub("", text or "").lstrip()


class Ollama(Provider):
    """Native Ollama API (``/api/chat``, ``/api/embed``).

    Reasoning models (e.g. Qwen 3 / 3.5) "think" before answering. With a small output
    budget the thinking can use every token and leave the answer empty, so:

    * ``think`` is sent at the top level of the payload (never inside ``options``),
      ``false`` by default; a model that does not support it gets the request again without it;
    * the answer is read from ``message.content`` only: ``message.thinking`` is never shown;
    * an inline ``<think>`` block is removed, in the full reply and while streaming;
    * ``num_predict`` and ``num_ctx`` come from the generation settings (initial values
      tuned for qwen3.5:4b on a 12 GB GPU: 1024 and 4096), and an answer cut off before any
      content is reported as such instead of being returned empty.
    """
    kind = "ollama"
    native_structured = True
    generation: dict = {}
    read_timeout = 300.0            # the first request also loads the model into memory

    def _gen(self, key: str):
        v = (self.generation or {}).get(key)
        return None if v in (None, "") else v

    def _limit(self) -> threading.BoundedSemaphore:
        return _slot(self._gen("max_concurrency") or 1)

    def _client(self) -> httpx.Client:
        return httpx.Client(timeout=httpx.Timeout(self.read_timeout, connect=10.0), transport=TRANSPORT,
                            headers=self.headers())

    def headers(self) -> dict:
        h = {"content-type": "application/json"}
        if self.api_key:
            h["authorization"] = f"Bearer {self.api_key}"
        return h

    def list_models(self) -> list[ModelInfo]:
        data = self._request("GET", "/api/tags")
        out = []
        for m in data.get("models", []):
            name = m.get("name") or m.get("model", "")
            caps = ["embeddings"] if "embed" in name.lower() else ["chat", "stream", "structured"]
            out.append(ModelInfo(name, name, caps))
        return out

    def _predict(self, max_tokens: int) -> int:
        """Output budget: the caller's need, capped by the configured num_predict."""
        cap = self._gen("num_predict")
        return min(int(max_tokens), int(cap)) if cap else int(max_tokens)

    def _payload(self, messages, model, system, max_tokens, temperature, stream) -> dict:
        msgs = ([{"role": "system", "content": system}] if system else []) + messages
        options: dict[str, Any] = {"temperature": temperature, "num_predict": self._predict(max_tokens)}
        if self._gen("num_ctx"):
            options["num_ctx"] = int(self._gen("num_ctx"))
        payload: dict[str, Any] = {"model": model, "messages": msgs, "stream": stream, "options": options}
        think = (self.generation or {}).get("think", False)
        if think is not None:                       # None = leave it to the model
            payload["think"] = bool(think)          # top level, as the native API expects
        if self._gen("keep_alive") is not None:
            payload["keep_alive"] = self._gen("keep_alive")
        return payload

    def _temp(self, default: float) -> float:
        t = self._gen("temperature")
        return float(t) if t is not None else default

    @staticmethod
    def _no_think_support(e: ProviderError) -> bool:
        return "think" in str(e).lower() and (e.status or 400) < 500

    def _post_chat(self, payload: dict) -> dict:
        try:
            return self._request("POST", "/api/chat", payload)
        except ProviderError as e:
            if "think" in payload and self._no_think_support(e):
                return self._request("POST", "/api/chat", {k: v for k, v in payload.items() if k != "think"})
            raise

    def _content(self, data: dict) -> str:
        msg = data.get("message") or {}
        text = strip_thinking(msg.get("content") or "")
        if not text.strip() and data.get("done_reason") == "length":
            raise ProviderError("Il modello ha esaurito i token di risposta prima di scrivere il testo "
                                "(spesso succede quando «ragiona» a lungo). Aumenta «Token di risposta» "
                                "nelle impostazioni AI o lascia il ragionamento disattivato.")
        return text

    def chat(self, messages, model, system="", max_tokens=2048, temperature=0.3) -> str:
        with self._limit():
            data = self._post_chat(self._payload(messages, model, system, max_tokens, self._temp(temperature), False))
        return self._content(data)

    def stream(self, messages, model, system="", max_tokens=2048, temperature=0.3) -> Iterator[str]:
        with self._limit():
            payload = self._payload(messages, model, system, max_tokens, self._temp(temperature), True)
            try:
                yield from self._stream(payload)
            except ProviderError as e:
                if "think" in payload and self._no_think_support(e):
                    yield from self._stream({k: v for k, v in payload.items() if k != "think"})
                else:
                    raise

    def _stream(self, payload: dict) -> Iterator[str]:
        """Yields answer text only. Thinking (``message.thinking`` or an inline ``<think>`` block)
        is dropped as it arrives."""
        inside = False          # within an inline <think> block
        started = False         # some answer text was produced
        buf = ""
        done_reason = None
        for line in self._stream_lines("/api/chat", payload):
            try:
                ev = json.loads(line)
            except ValueError:
                continue
            if ev.get("error"):
                raise ProviderError(f"Ollama: {str(ev['error'])[:200]}", 400)
            if ev.get("done"):
                done_reason = ev.get("done_reason")
            piece = (ev.get("message") or {}).get("content") or ""
            if not piece:
                continue
            buf += piece
            out = ""
            while buf:
                if inside:
                    end = buf.find("</think>")
                    if end < 0:
                        buf = buf[-8:] if len(buf) > 8 else buf   # keep a possible partial tag
                        break
                    buf, inside = buf[end + 8:], False
                    continue
                start = buf.find("<think>")
                if start < 0:
                    keep = 0                              # hold back a possible partial "<think"
                    for n in range(min(6, len(buf)), 0, -1):
                        if "<think>".startswith(buf[-n:]):
                            keep = n
                            break
                    out, buf = out + buf[:len(buf) - keep], buf[len(buf) - keep:]
                    break
                out, buf, inside = out + buf[:start], buf[start + 7:], True
            if not started:
                out = out.lstrip()
            if out:
                started = True
                yield out
        if buf and not inside:
            started = True
            yield buf
        if not started and done_reason == "length":
            raise ProviderError("Il modello ha esaurito i token di risposta prima di scrivere il testo. "
                                "Aumenta «Token di risposta» nelle impostazioni AI o lascia il ragionamento disattivato.")

    def structured(self, messages, model, schema, name="result", system="", max_tokens=4096) -> Any:
        p = self._payload(messages, model, system, max_tokens, 0.0, False)
        p["format"] = schema
        with self._limit():
            data = self._post_chat(p)
        return extract_json(self._content(data))

    def embed(self, texts, model) -> list[list[float]]:
        payload: dict[str, Any] = {"model": model, "input": texts}
        if self._gen("keep_alive") is not None:
            payload["keep_alive"] = self._gen("keep_alive")
        with self._limit():
            return self._request("POST", "/api/embed", payload).get("embeddings", [])


ADAPTERS: dict[str, type[Provider]] = {
    "anthropic": Anthropic, "openai": OpenAI, "gemini": Gemini,
    "openai_compatible": OpenAICompatible, "ollama": Ollama,
}


def build(cfg: dict, api_key: Optional[str]) -> Provider:
    cls = ADAPTERS.get(cfg["kind"])
    if not cls:
        raise ProviderError(f"Tipo di provider sconosciuto: {cfg['kind']}")
    return cls(cfg["id"], cfg.get("base_url"), api_key, cfg.get("label"))
