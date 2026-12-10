"""Replaceable embedding service.

Two kinds of embedder share one interface:

* builtin — a local feature-hashing embedder (word unigrams/bigrams plus
  character n-grams, accent- and case-insensitive). It runs everywhere with no
  model download and no network, and is robust to inflections ("progetto" /
  "progetti") and partial words. It is NOT a neural model: it matches wording,
  not meaning. For real semantic search configure an embedding model (Ollama
  locally, or OpenAI / Gemini / a compatible API remotely). The interface says
  which one is active.
* provider — any configured provider model with the "embeddings" capability.
  When that provider is external, indexing and query embedding send text out,
  so they go through the privacy guard like every other AI call.

Vectors are cached by chunk content hash and embedder id: unchanged chunks are
never embedded twice.
"""
from __future__ import annotations

import hashlib
import math
import re
import unicodedata
from array import array
from typing import Optional

try:  # optional acceleration
    import numpy as _np  # type: ignore
except Exception:  # pragma: no cover
    _np = None

STOP = set("""
a ad al alla alle allo agli ai anche che chi ci con cosa da dal dalla dalle dei del della delle dello degli di
e ed gli ha hai ho i il in io la le lo loro ma mi mia mie mio miei ne nei nel nella nelle nello negli non o per
piu più quale quali quando quanto quello questa queste questi questo se si sia sono su sua sue suo suoi sul sulla
tra tu un una uno vi è era sei siamo the of and to in is it that for on with as was are be this by an or at from
""".split())

WORD = re.compile(r"[a-z0-9]+")


def normalize(text: str) -> str:
    t = unicodedata.normalize("NFKD", text.lower())
    return "".join(ch for ch in t if not unicodedata.combining(ch))


def to_blob(vec: list[float]) -> bytes:
    return array("f", vec).tobytes()


def from_blob(blob: bytes) -> array:
    a = array("f")
    a.frombytes(blob)
    return a


def l2(vec: list[float]) -> list[float]:
    n = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [x / n for x in vec]


class Embedder:
    id = "base"
    local = True
    label = ""

    def embed(self, texts: list[str]) -> list[list[float]]:
        raise NotImplementedError


class HashingEmbedder(Embedder):
    DIM = 768
    id = "builtin:hash-768-v1"
    local = True
    label = "Incorporato (locale, lessicale)"

    def _features(self, text: str) -> dict[int, float]:
        words = [w for w in WORD.findall(normalize(text)) if w not in STOP and len(w) > 1]
        feats: dict[int, float] = {}

        def add(token: str, weight: float):
            h = int.from_bytes(hashlib.blake2b(token.encode(), digest_size=8).digest(), "little")
            idx = h % self.DIM
            sign = 1.0 if (h >> 63) & 1 else -1.0
            feats[idx] = feats.get(idx, 0.0) + sign * weight

        for i, w in enumerate(words):
            add("w:" + w, 1.0)
            stem = w[:6] if len(w) > 6 else w
            add("s:" + stem, 0.8)
            padded = f"^{w}$"
            for k in range(len(padded) - 3):
                add("c:" + padded[k:k + 4], 0.25)
            if i:
                add("b:" + words[i - 1] + "_" + w, 0.6)
        return feats

    def embed(self, texts: list[str]) -> list[list[float]]:
        out = []
        for t in texts:
            vec = [0.0] * self.DIM
            for idx, v in self._features(t).items():
                vec[idx] = math.copysign(math.log1p(abs(v)), v)
            out.append(l2(vec))
        return out


class ProviderEmbedder(Embedder):
    BATCH = 64

    def __init__(self, provider, model: str):
        self.provider = provider
        self.model = model
        self.id = f"{provider.pid}:{model}"
        self.local = provider.local
        self.label = f"{provider.label} · {model}"

    def embed(self, texts: list[str]) -> list[list[float]]:
        out: list[list[float]] = []
        for i in range(0, len(texts), self.BATCH):
            out.extend(l2(list(v)) for v in self.provider.embed(texts[i:i + self.BATCH], self.model))
        return out


def top_k(query: list[float], items: list[tuple[str, bytes]], k: int) -> list[tuple[str, float]]:
    """Cosine similarity (vectors are L2-normalised) between `query` and stored blobs."""
    if not items:
        return []
    if _np is not None:
        q = _np.asarray(query, dtype=_np.float32)
        mat = _np.frombuffer(b"".join(b for _, b in items), dtype=_np.float32).reshape(len(items), -1)
        if mat.shape[1] != q.shape[0]:
            return []
        scores = mat @ q
        order = _np.argsort(-scores)[:k]
        return [(items[i][0], float(scores[i])) for i in order]
    scored = []
    for key, blob in items:
        v = from_blob(blob)
        if len(v) != len(query):
            continue
        scored.append((key, sum(a * b for a, b in zip(query, v))))
    scored.sort(key=lambda x: -x[1])
    return scored[:k]


def cosine(a: list[float] | array, b: list[float] | array) -> float:
    return sum(x * y for x, y in zip(a, b))


BUILTIN = HashingEmbedder()


def describe(embedder: Optional[Embedder]) -> dict:
    e = embedder or BUILTIN
    return {"id": e.id, "label": e.label, "local": e.local,
            "semantic": not isinstance(e, HashingEmbedder)}
