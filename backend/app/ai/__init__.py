"""Intelligence layer of SECOND SELF (Phase 3).

Modules are deliberately small and separate:

* store       — per-device AI database (chunks, vectors, candidates, audit, chats),
                AI settings and the local secret store. Everything here is derived
                or device-local and can be deleted: the Markdown vault stays canonical.
* providers   — provider adapters (Anthropic, OpenAI, OpenAI-compatible, Gemini, Ollama)
                behind one interface, with capability discovery.
* privacy     — operating modes (local / assisted / connected) and the guard every
                AI call goes through.
* chunking    — heading-aware splitting of Markdown documents.
* embeddings  — replaceable embedding service (built-in local hashing or a provider).
* retrieval   — chunk index synchronisation and hybrid search (FTS + vector +
                metadata + relationships, fused with reciprocal rank fusion).
* rag         — the Librarian: grounded answers with verified citations.
* memory      — memory candidates, review workflow, memory history.
* relations   — suggested relationships and graph exploration.
* operations  — summaries, organisation and analysis proposals.
* conv_import — parsers for ChatGPT / Claude / Gemini / Markdown conversation exports.
* bridge      — Context Bridge: portable context packs under a token budget.
* maintenance — library maintenance findings.
"""
