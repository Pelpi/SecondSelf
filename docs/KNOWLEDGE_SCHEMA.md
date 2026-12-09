# Knowledge schema (v1)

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
* projects: `idea, planned, active, on_hold, completed, abandoned, unknown`
* other: `draft, current, unprocessed, processed, archived`

## Identity aspects
`who_i_am, background, education, professional_experience, interests, personality, values,
ambitions, strengths, weaknesses, learning_preferences, aesthetic_preferences, thinking_style, philosophy`

## Links
* Frontmatter `related` (typed relationships).
* Inline `[[id]]` or `[[id|label]]` in the body (relationship `mentions`). Title matches also resolve.

## Dates
`created`/`updated` are record dates; `event_date` is the real-world date. The Timeline lets
you switch between the three, so "when it happened" is never confused with "when I wrote it down".

## History
App edits save the previous version as `00_SYSTEM/_history/<id>/<YYYYMMDDTHHMMSS>-<device>.md`
plus a `.json` sidecar (`reason`, `device`, `previous_hash`, `new_hash`, `action`).

## Reserved folders (not indexed)
Any folder starting with `_` or `.`: `00_SYSTEM/_history`, `_templates`, `_trash`, `_conflicts`.
Templates in `00_SYSTEM/_templates/<type>.md` are editable; `{{title}}` and `{{today}}` are substituted.
