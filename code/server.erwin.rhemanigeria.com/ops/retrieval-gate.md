# Retrieval gate (T031)

Status: NOT PASSED. The decision workflow stays disabled until this gate
passes on the real source. Config flag: `DECISION_DRAFTS_ENABLED` defaults
to `false` and must be set explicitly only after a recorded pass.

## Placeholders to record before running

- Verified authoritative head (commit SHA, branch): TBD
- Access policy version and approval record: TBD (current policy is Proposed)
- Embedding profile: `nvidia/nv-embedqa-e5-v5`, 1024 dimensions, cosine
- Provider route and content-class approval: TBD
- Account bindings for pilot identities: TBD

## Assumptions recorded for Chunk 2

- Embedding dimension: 1024 (`vector(1024)` in migration 004), per
  retrieval-design.md.
- PDF extraction: dependency-free FlateDecode text-stream extraction.
  pdfjs-dist was not added; scanned PDFs are reported partial/unavailable,
  never faked. Revisit with pdfjs-dist when a pinned install is approved.
- Mastra: deferred. Agents are implemented as a gateway-routed persona
  layer (`agents/agent.ts`) with a memory interface (`agents/memory.ts`);
  no Mastra dependency was added to avoid breaking install.
- OOXML extraction uses pinned `jszip@3.10.1` only; YAML frontmatter uses
  a dependency-free subset parser for parity with
  `scripts/check_corpus_metadata.py`.

## How to run the gate

1. Provision the isolated database and fixture identities (see quickstart).
2. Run the fixture acceptance suite (Q01-Q20 plus replays) with the
   standard build and test commands. All must pass with zero unauthorised
   documents in either candidate stream.
3. Point the service at the verified head with an approved policy and an
   approved provider route, then re-run the same acceptance set against
   the real sources.
4. Record head, policy, profile, provider and results below; only then
   set `DECISION_DRAFTS_ENABLED=true`.

## Results

| Date | Head | Policy | Profile | Provider | Result |
|---|---|---|---|---|---|
| - | - | - | - | - | Pending |
