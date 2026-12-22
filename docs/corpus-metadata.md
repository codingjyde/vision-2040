# Ask Erwin corpus metadata

## Document Control

| Field | Detail |
|---|---|
| Document | Ask Erwin corpus metadata |
| Version | 1.0.0 |
| Status | Draft |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-22 |
| Supersedes | None |

## Scope

This is the metadata contract for the [repository service specification](../specs/001-system-architecture/spec.md#functional-requirements) and [retrieval decision](../corpus/organisational-intelligence-platform-architecture/22-architecture-decision-register.md#arch-022-search-and-retrieval-architecture). It covers repository-managed Markdown in the organisational corpus. The site pages in [corpus/docs](../corpus/docs/index.md) and the deck-building assets are outside this corpus inventory.

Markdown records carry their metadata in the opening YAML frontmatter block. The [binary source catalogue](../corpus/retrieval-files.yml) carries the same fields for reviewed PDFs, Word documents, presentations and workbooks. An unlisted binary has no retrieval record and stays outside retrieval. Keep preserved originals, even when a canonical record serves the same material.

## Required fields

| Field | Meaning |
|---|---|
| id | Stable, unique identifier for the record. Keep it when moving the file or updating its version. |
| title | Document title. |
| purpose | What the document is for. |
| kind | One of document, scaffold, navigation, template, historical or duplicate. |
| owner | Recorded owner, or null if unassigned. |
| status | Proposed, Draft, Review, Approved, Released, Superseded, Archived, or null if the lifecycle is unknown or inapplicable. |
| version | Recorded edition or version as a string, or null if absent. |
| classification | Approved Access Class from the governance configuration, or null while unassigned. |
| workstream | One recorded workstream code from WS01–WS09, or null where unassigned or cross-cutting. |
| related_documents | A list of existing repository-relative file paths. Use an empty list if none apply. |
| approval_status | approved, draft_approved, unapproved, or null if no approval evidence is recorded or approval does not apply. |
| review_cycle | Recorded review cadence, or null if absent. |
| provenance | Where the content or status came from. Include the supporting decision, register or source reference when relevant. |
| last_updated | Recorded content date as a quoted YYYY-MM-DD string, or null if absent. |
| retrieval | One of default, reference or excluded. |

Use the authoritative sources for each fact. Decision records marked Accepted count as Approved. A governing discussion draft approved as a draft keeps Draft status with draft_approved approval status. Preserve existing document version and approval evidence when backfilling a record.

The optional canonical field points from an excluded duplicate or alternate-format edition to its canonical corpus record. An optional superseded_by field points to the recorded successor of a superseded source. Both paths are relative to the repository root. Keep the existing Leadership Guide period and official_workstream_name fields where already recorded.

## Retrieval selection

- Default candidates are current Approved or Released documents with recorded approval and a known version.
- Reference candidates can support source review when the request permits draft or reference material. Responses must identify the lifecycle status.
- Excluded records remain available in the repository for context, navigation or preservation. Scaffolds, templates, superseded material and duplicate editions stay outside the first retrieval index.
- A candidate remains unavailable to users and models while its Access Class is null or absent from the approved governance configuration. The repository service checks the invoking user's permission before ranking any document. Candidate status alone grants no access.

## Validation

The [existing link workflow](../.github/workflows/link-integrity.yml) runs both validators. Use the same commands from the repository root.

```sh
python -m pip install PyYAML==6.0.3
python -B scripts/check_corpus_metadata.py
python scripts/check_markdown_links.py
```

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Defined the metadata contract, catalogue format and eligibility rules for the first retrieval build. |
