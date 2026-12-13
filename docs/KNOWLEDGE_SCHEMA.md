# Knowledge schema (v1, Phase 2 fields)

Each knowledge item is one Markdown file with YAML frontmatter. The same schema is described
inside every vault in `00_SYSTEM/SCHEMA.md`, so the data documents itself.

```yaml
---
id: domor-design-a1b2c3          # required, unique, never changes (even if the file moves)
title: Domor Design
type: project                    # see types
category: progetti               # free text
status: active                   # see statuses (optional)
created: 2026-01-10              # when it was first recorded
updated: 2026-03-02              # last modification
event_date: 2025-06-01           # when it actually happened (optional; ≠ created)
source: user_input               # provenance: user_input, quick_capture, seed_profile, import:<file>, ai:<provider>…
confidence: confirmed            # see confidence
identity_aspect: interests       # optional, links the item to a section of the identity profile
tags: [stampa-3d, branding]
related:                         # explicit relationships
  - seed-interessi               # plain id → rel "related"
  - {id: seed-agatha, rel: inspired_by}
aliases: []                      # optional alternative titles
schema_version: 1
# optional, Phase 2
favorite: true                   # shown in Favorites
archived: true                   # hidden from normal views; restorable; never deleted
priority: high                   # low | medium | high (projects)
start_date: 2026-01-10           # projects
target_date: 2026-03-31          # projects — deadline shown on Projects / Dashboard
objective: One-sentence goal     # projects
inbox_status: unprocessed        # Inbox items only
attachments:                     # files copied by the importer, relative to the vault root
  - 99_ASSETS/pdf/2026/ab12cd34-report.pdf
source_hash: 3f9a…               # SHA-256 of the imported original (duplicate detection)
---
```

Unknown keys are preserved untouched (the schema is extensible).

## Types
`fact, opinion, belief, preference, goal, project, idea, experience, skill, decision, person,
event, hypothesis, reference, knowledge` (from the specification) plus:
* `note` — unclassified capture (Inbox)
* `system` — documentation of the system itself (section READMEs, schema, conventions)

## Confidence (provenance level)
| value | meaning |
|---|---|
| `confirmed` | explicitly confirmed by the owner |
| `extracted` | extracted from a source (document, conversation) |
| `inferred` | AI-generated interpretation — never shown as a confirmed fact |
| `unverified` | assumption / provisional — needs confirmation |
| `outdated` | was true, is no longer current — kept for history, never deleted |

## Statuses
* projects: `idea, planning, active, on_hold, completed, archived, abandoned, unknown`
  (`planned` from Phase 1 is read as `planning`)
* other documents: `draft, current, superseded`
* Inbox (`inbox_status`): `unprocessed, in_review, accepted, rejected, archived`

Statuses are free text in the files; these are the values the UI recognizes.

## Projects
Tasks are Markdown checklist items (`- [ ]` / `- [x]`) in the body — under `## Attività` by
convention; checklist items under a heading containing "Milestone" are milestones. The index derives
`tasks_total`, `tasks_done` and `progress` from them; nothing is stored twice. Ticking a box in the
preview edits that exact line of the file.

## Inbox workflow
Capture kinds and their suggested type: note → `note`, document → `knowledge`, idea → `idea`,
link → `reference`, project note → `project`, decision → `decision`, info → `fact`.
An item stays in `01_INBOX/` with its `inbox_status` until it is converted: conversion moves the
file to the chosen section, sets type/category/tags/confidence, removes `inbox_status` and keeps the
same `id`. Rejected items are kept (status `rejected`), never deleted silently.

## Attachments & import
Imported originals live in `99_ASSETS/<kind>/<year>/<hash8>-<filename>` and are listed in
`attachments`. The document body ends with a `## Fonte` section linking the original with a
relative path, so the link also works in Obsidian. `source` is `import:<filename>`.

## Towers (SELF CASTLE)
`tower` (optional): `cultura`, `lavoro`, `creativita` or `personale` (aliases like
"Torre del Lavoro" are accepted). Towers are logical views computed by the index, never folders.
When `tower` is absent the index derives it — vault section > words in category/tags/title > type
— and records the reason (`tower_origin`: explicit, section, keywords, type, default). Only an
explicit value is written to the file. Documents in the Personal tower are treated as private for
external AI providers while "protect personal tower" is on (default).

Imports also write `original_path` (the path inside the dropped folder or ZIP) and, for images,
audio and video, `media` (kind, size, dimensions or duration when known).

### Buildings, rooms and shelves (living castle)
`tower` also accepts the slug of a building made in the Architect's Workshop (registry in
`00_SYSTEM/castle.json`, see [SELF_CASTLE.md](SELF_CASTLE.md)). When absent, a building's own rules
(categories, tags) come before the four towers' rules (`tower_origin: rule`).
`room` (optional): id of a room of that building; `shelf` (optional): name of the shelf. Both are
written only when you choose them; otherwise rooms and shelves are computed from category, tags,
type and title every time they are read. Changing them never moves the file.

## Identity aspects
`who_i_am, background, education, professional_experience, interests, personality, values,
ambitions, strengths, weaknesses, learning_preferences, aesthetic_preferences, thinking_style, philosophy`

## Links
* Frontmatter `related` (typed relationships). Relation types:
  `related, part_of, supports, contradicts, affects, uses, involves, inspired_by, depends_on,
  derived_from, mentions`.
* Inline `[[id]]` or `[[id|label]]` in the body (relationship `mentions`). Title matches also resolve.
* Backlinks are computed by the index (not written into the target file).

## Dates
`created`/`updated` are record dates; `event_date` is the real-world date. The Timeline lets
you switch between the three, so "when it happened" is never confused with "when I wrote it down".

## History & activity
Every action through the app (except toggling a favorite) writes `00_SYSTEM/_history/<id>/<YYYYMMDDTHHMMSS>-<device>-<rand>.json`
(`action`, `reason`, `device`, `title`, `path`, hashes). Actions: create, update, patch (metadata),
archive, restore, duplicate, relate, unrelate, task, capture, convert, import, trash, onboarding and
inbox_<status>. When the content changes, the previous version is also saved as a `.md` snapshot next to
it. The Dashboard activity feed and the per-document history are read from these files.

## Reserved folders (not indexed)
Any folder starting with `_` or `.`: `00_SYSTEM/_history`, `_templates`, `_trash`, `_conflicts`.
Templates in `00_SYSTEM/_templates/<type>.md` are editable; `{{title}}` and `{{today}}` are substituted.
