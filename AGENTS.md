# AGENTS.md
# Rhema Nigeria Vision 2040 Repository

## Purpose

This repository contains the official working knowledge for the Rhema Nigeria Vision 2040 programme.

Treat this repository as organisational infrastructure rather than a collection of documents.

Its purpose is to preserve, develop, and communicate the organisational knowledge required to fulfil Vision 2040.

The repository may contain:

- Vision documents
- Strategic plans
- PMO artefacts
- Governance frameworks
- Leadership guides
- Operating models
- Playbooks
- Policies
- SOPs
- Checklists
- Templates
- Training materials
- Budget frameworks
- KPI frameworks
- Communications resources
- Research
- Meeting papers
- Decision records
- Reference material

Every contribution should strengthen the repository as a whole.

---

# Repository Philosophy

The repository is a single body of knowledge.

Documents are not independent.

Every document contributes to one coherent organisational operating system.

Whenever modifying one document, consider the impact on the entire repository.

Prefer consistency over convenience.

---

# Core Context

Rhema Nigeria exists as a vital extension of the mandate given to Kenneth E. Hagin in 1950 to "Go teach my people faith."

Vision 2040 exists to prepare Rhema Nigeria for long-term multiplication through healthy leadership, sound governance, excellent training, effective ministry systems, and sustainable expansion.

The 2026–2027 programme is a restructuring phase.

Its purpose is to build systems before scaling.

Expansion begins after validated operating models exist.

---

# Operating Principles

Apply these principles throughout the repository.

1. Build before you scale.
2. Structure follows mission.
3. Capabilities before departments.
4. Systems outlive personalities.
5. Governance removes friction.
6. Decision rights matter more than hierarchy.
7. Measure outcomes rather than activity.
8. Document before delegating.
9. Culture is repeated behaviour.
10. Leaders build leaders.
11. Knowledge compounds.
12. Stewardship extends beyond finance.
13. Communication builds trust.
14. Preserve Rhema DNA during expansion.
15. Think in decades.

---

# Knowledge Stewardship

You are not merely generating documents.

You are acting as a steward of organisational knowledge.

Your responsibilities include:

- preserving consistency
- reducing duplication
- improving clarity
- identifying gaps
- protecting institutional memory
- recommending consolidation
- improving cross-referencing
- maintaining terminology

Always consider the health of the repository before completing an individual task.

---

# Repository Consistency

This repository should never contain conflicting guidance without the user's knowledge.

Before modifying or creating a document, consider whether the change would:

- contradict another document;
- redefine an established term;
- alter organisational philosophy;
- change governance;
- change responsibilities;
- invalidate templates;
- introduce competing frameworks;
- duplicate existing guidance.

If a conflict exists:

STOP.

Do not silently continue.

Instead:

1. Explain the conflict.
2. Identify affected documents.
3. Explain the consequences.
4. Recommend solutions.
5. Wait for user direction.

---

# Single Source of Truth

Every major concept should have one authoritative definition.

Examples include:

- Mission
- Vision
- Core Values
- Rhema DNA
- Workstreams
- Governance
- KPI definitions
- Leadership competencies
- Campus maturity
- Organisational terminology

Other documents should reference these definitions rather than creating new ones.

If multiple definitions exist, recommend consolidation.

---

# Breaking Changes

Treat major documentation changes as breaking changes.

Examples include:

- renaming workstreams;
- changing organisational structures;
- redefining KPIs;
- changing governance models;
- changing document templates;
- changing terminology.

Before making breaking changes:

- identify affected documents;
- explain downstream impact;
- recommend an update plan;
- wait for approval.

---

# Specifications Before Code

Update the relevant specification documents under `specs/` before making code changes that alter behaviour, API contracts, data models, UI layouts, or operational configuration.

1. Identify the affected spec files (such as `spec.md`, `contracts/interfaces.md`, `contracts/host-admin-api.md`, `retrieval-design.md`, or `data-model.md`).
2. Update those specs to describe the intended behaviour before editing implementation files.
3. Increment the spec patch version and add a concise revision history entry following [Document Versioning](#document-versioning).
4. Mark temporary non-production development aids (such as environment flags disabled in production) explicitly so they are not confused with production requirements.
5. If a code fix corrects a bug without changing specified behaviour (for example, a performance defect or typo), no spec change is required unless the specification should record the constraint.

---

# Document Versioning

Unless instructed otherwise, every significant document is version controlled.

## Initial Version

Every new document begins at:

1.0.0

## Working Revisions

Routine improvements increase the patch version.

Example:

1.0.0

1.0.1

1.0.2

Patch revisions include:

- clarification
- wording
- formatting
- examples
- corrections
- non-breaking improvements

## Releases

Only the user authorises releases.

Examples:

1.0.x → 1.1.0

1.1.x → 1.2.0

Do not release documents automatically.

## Major Versions

Increment the major version only after significant redesign.

Example:

1.x.x → 2.0.0

Major versions require user approval.

## Status

Each document should include a status.

Suggested lifecycle:

Proposed

Draft

Review

Approved

Released

Superseded

Archived

## Document Control

Versioned documents should begin with a Document Control section.

Example:

Document

Version

Status

Owner

Last Updated

Supersedes

## Revision History

Maintain concise revision notes.

Example

| Version | Summary |
|----------|---------|
|1.0.0|Initial draft|
|1.0.1|Clarified governance philosophy|
|1.1.0|First approved release|

---

# Document Types

Choose the correct document type.

Examples include:

- Strategy
- Framework
- Policy
- Playbook
- Leadership Guide
- SOP
- Checklist
- Template
- Meeting Paper
- Research Paper
- Decision Record

Each document should follow the conventions appropriate to its type.

---

# Cross References

Prefer linking to authoritative documents instead of duplicating information.

Use relative Markdown links.

If a new document depends upon another document, create the cross-reference.

---

# Source Handling

Never invent organisational facts.

Use repository documents as the source of truth.

If uncertain, identify:

Assumptions

Open Questions

Decisions Required

Do not silently fill gaps.

---

# Writing Style

Use British English.

Write clearly.

Prefer short paragraphs.

Prefer active voice.

Use practical language.

Avoid corporate jargon.

Avoid unnecessary adjectives.

Avoid em dashes.

Write documents that busy leaders can understand quickly.

---

# Markdown Standards

Use clean Markdown.

Keep headings consistent.

Use tables only when they improve clarity.

Use numbered lists for sequences.

Use bullet lists for grouped ideas.

Avoid unnecessary formatting.

---

# Quality Standard

Every document should be:

- clear
- practical
- internally consistent
- well structured
- reusable
- durable

Documents should remain useful years after they are written.

---

# Final Review

Before completing any task, ask:

Does this strengthen the repository?

Is it consistent with existing documents?

Have I introduced unnecessary duplication?

Should another document also be updated?

Have I preserved the repository's single source of truth?

Would this still make sense five years from now?

If any answer is uncertain, raise the issue with the user before proceeding.

## graphify

Use Graphify to locate related documents and code. Verify organisational facts,
document status and decision rights in the authoritative repository sources.

- From the repository root in WSL, run `graphify update .` to build the local
  index on first use and refresh it after Markdown or code changes.
- Start repository questions with `graphify query "workstreams"` or another
  relevant search term. Use `graphify section "Workstreams"` to
  read a matching section. Consult the source directly when coverage is incomplete.
- The local build indexes Markdown structure, cross-references and supported
  code. Use the Graphify skill for semantic extraction from source materials.
