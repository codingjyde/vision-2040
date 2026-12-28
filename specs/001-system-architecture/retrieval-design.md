# Erwin first-release retrieval design

## Document Control

| Field | Detail |
|---|---|
| Document | Erwin first-release retrieval design |
| Version | 1.0.2 |
| Status | Draft |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-27 |
| Supersedes | None |

## Scope

This design implements [ARCH-022](../../corpus/organisational-intelligence-platform-architecture/22-architecture-decision-register.md#arch-022-search-and-retrieval-architecture) and [FR-034](spec.md#fr-034) for the first milestone of the [approved release](../../PLAN.md#approved-first-team-release-scope). The repository service reads Git and checks access. The retrieval worker builds the derived PostgreSQL index. The model gateway handles hosted requests. Projects and general conversation sharing follow the first release.

Use the [20-question acceptance set](retrieval-acceptance.md) to verify retrieval before enabling governed writes. Its isolated identities and classifications are test data. Live retrieval requires the approved policy, actual account bindings and classifications, and permission to send the relevant content to the selected hosted endpoints. [Corpus metadata](../../docs/corpus-metadata.md) · [Repository access rules](../../docs/repository-access.md) · [Model governance](../../.specify/memory/constitution.md#vi-hosted-models-gateway-enforced)

## File formats and extraction

| File | Extraction | Citation locator |
|---|---|---|
| UTF-8 Markdown (.md) | Parse frontmatter and body separately using a dependency-free YAML subset covering scalars, quoted strings, null, multi-line plain scalar continuations, folded/literal block scalars with chomping, nested mappings, inline lists with quote-aware splitting, and block sequences (including zero-indent sequences). Preserve the heading tree, paragraphs, list items, table headings and row labels. Keep meaningful link text. Skip navigation, raw HTML, and fenced code in the first-release knowledge index. | Heading and line range |
| Text PDF (.pdf) | Use PDF.js page text and coordinates. Where the lightweight built-in parser extracts PDF objects/streams and `Tj`/`TJ` operators, use linear `O(N)` scanning rather than backtracking regular expressions to prevent CPU stalls on large documents. Group text in reading order within a page and retain row or column labels when the layout establishes their relationship. Flag pages with no usable text or an ambiguous layout for review. | 1-based physical PDF page, plus a heading when available |
| Word (.docx) | Read the main OOXML document with headings, body paragraphs, lists and tables in document order. Extract visible insertions and omit deleted text, comments, headers and footers. Flag unresolved tracked changes for review before treating the document as approved guidance. | Heading and paragraph or table-row range |
| PowerPoint (.pptx) | Read slides in presentation order. Extract visible titles, text boxes and tables. Exclude hidden slides and speaker notes. | 1-based slide number and title |
| Excel (.xlsx) | Read visible worksheets and cells, with the sheet name, table or header context, raw cell value and display format. Preserve typed dates, percentages, units, blanks and zeros. Read saved formula results when present. Flag formula cells with no cached value. | Worksheet and cell range |

Use the Markdown frontmatter and [binary catalogue](../../corpus/retrieval-files.yml) to select files. Unlisted binary files, excluded records, duplicates, scaffolds, templates, histories and the MkDocs site stay out of the first retrieval index. The approved metadata takes precedence over the filename. A reference record without a known version requires metadata review before indexing so that every citation can carry a version.

Extract in the worker with no network access during parsing. Reject encrypted files and unexpected formats. Do not execute document code, formulas or external links. Cap each source at 50 MiB, OOXML expansion at 100 MiB and 5,000 entries, and parsing at 30 seconds. Hold files over those limits for review. Scanned PDFs, screenshots, charts without extractable values, legacy Office formats and media require a separately prepared text source. Record partial extraction so an unreadable page or range cannot be presented as verified. Pin the reader implementations and record the extractor revision. [PDF.js page text API](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html#getTextContent)

## Chunking and embeddings

1. Normalise Unicode and whitespace. Keep sentence, list-item and table-row boundaries and the source locator of each block. Split on headings, pages, slides or worksheets as appropriate. Keep table headers with every row group. Split an oversized block into labelled parts without dropping text or separating a number from its units.
2. Target **300 source tokens** per chunk, with at most **384** including any overlap. Use up to **48 tokens** of overlap within a section when needed for continuity. Prefix the embedding input with a title and short heading or table context. Cap the complete input, including prefix and tokenizer special tokens, at **480 tokens**. Derive each chunk ID from the stable document ID, Git blob, extractor revision, chunker revision and ordinal. A rename alone keeps the ID stable. If a Request exceeds the query budget, ask for a narrower question.
3. Use the hosted NVIDIA model **nvidia/nv-embedqa-e5-v5** for the first embedding profile, with **1,024 dimensions** and cosine distance. Pin the matching tokenizer. Call the NVIDIA HTTPS embedding endpoint through the gateway with input type **passage** for indexing, **query** for search, float output and truncation set to **NONE**. The 480-token limit stays below the model card's 512-token limit. [NVIDIA model card](https://docs.api.nvidia.com/nim/reference/nvidia-nv-embedqa-e5-v5) · [NVIDIA embeddings API](https://docs.api.nvidia.com/nim/reference/nvidia-nv-embedqa-e5-v5-infer)
4. Send only the selected embedding input through the gateway. Require an approved endpoint and content policy for ingestion and query text. The user's permission to read material does not grant permission to send it to a hosted provider. Use approved synthetic data for the initial integration check. Keep one embedding profile per active index, identified by provider, model, tokenizer, input format and chunker revision. A profile change requires a rebuilt generation and acceptance checks before switching.

## Candidate selection and ranking

1. Resolve the latest trusted Git head, the indexed generation and the user's current access. Filter by current document version, allowed retrieval mode and the document's Access Class before computing either lexical rank or vector distance. An approval Task's limited visibility does not add its source content to ordinary conversation retrieval. Unknown classifications, missing grants and revoked grants produce no eligible candidates.
2. Rank the authorised candidates using PostgreSQL full-text search and exact pgvector cosine search. Use English lexical terms for prose and an exact identifier or number match for workstream codes, goal numbers and versions. Keep the authorisation subset materialised before ranking. Retrieve up to 20 chunks per ranking and fuse the two ranked lists using reciprocal rank fusion with a constant of 60. Break ties by stable chunk ID. Send up to six supported chunks to generation, normally no more than two per document. Exact search fits the initial corpus and keeps the access filter ahead of ranking. [PostgreSQL full-text indexes](https://www.postgresql.org/docs/current/textsearch-indexes.html) · [PostgreSQL CTE materialisation](https://www.postgresql.org/docs/current/queries-with.html#QUERIES-WITH-CTE-MATERIALIZATION) · [pgvector exact search](https://github.com/pgvector/pgvector#querying)
3. Search approved guidance first. A request that explicitly asks for a draft can select authorised reference material. For an ordinary factual lookup with only draft evidence, label the answer and its sources as draft. An approved-only request or recommendation must stay within approved authority. A missing or inaccessible source produces the same user-facing result without confirming that a hidden record exists.
4. Recheck current permissions and the authoritative Git revision before loading passages or sending them to the model. Recheck before displaying a Response if permissions or the active generation changed in flight. Use the index to find locators and reload source text from the identified Git blob with the pinned extractor. Cite each supported factual claim with the document title, recorded status and version, and an access-checked locator. Display the serving Response model as specified in FR-017.

When embeddings are unavailable or external transmission is disallowed for the query, use labelled full-text retrieval against the current authorised index. Return authorised source links or a clear unavailable message if no approved model route can use the passages. Avoid serving an old source or ranking from a manifest whose revision or access rules cannot be verified.

## Index storage and updates

Git remains the source of document bodies. Store document ID, path, version, lifecycle and Access Class, Git blob and commit references, extractor and profile revisions, source locators, lexical vectors, embeddings and processing status in PostgreSQL. The index is disposable and rebuildable. Keep durable document prose and complete extracted text out of PostgreSQL. Protect derived index data with the same access controls as the source.

1. After a validated commit reaches the protected authoritative branch, enqueue an idempotent reconciliation keyed by repository, target commit and extraction and embedding profile. A periodic comparison against the branch head recovers missed events. Draft branches are outside the authoritative index.
2. Compare the target snapshot with the indexed manifest by document ID, Git blob and metadata. Update the path on rename. A new blob requires extraction. A metadata-only change updates the authoritative record and reuses an embedding only if its complete input and profile are unchanged and the provider is still permitted for the document. Remove obsolete index entries on deletion, supersession or exclusion. Recheck live membership and grant changes on every Request without waiting for re-indexing.
3. Stage the new records and publish the manifest and search rows atomically for the verified target. Persist an explicit unavailable or partial state for any extraction failure. If extraction succeeds but vector creation fails, publish only current, authorised lexical rows and mark the document vector pending. Never pair stale vectors with the new blob. When an affected record cannot be verified as current, exclude it from answers. If the service cannot determine which indexed records are still current, withhold results. A duplicate or older queued commit cannot replace a newer published generation.
4. Retry transient failures through the worker with bounded backoff and preserve job status and the correlation ID. Keep the last valid generation until the replacement is ready, serving entries from it only when the repository service can verify that their source, status and access remain current. Rebuild from the current Git snapshot and switch generations only after checking the content manifest, access filters and [acceptance set](retrieval-acceptance.md).

The release gate requires a passing acceptance set, including denied replays, version replacement and deletion, and SC-006 concurrency verification on the intended deployment. Report coverage gaps and provider failures as such. [Feature success criteria](spec.md#success-criteria)

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Specified first-release formats, extraction, chunking, embedding profile, access-filtered ranking and index update behaviour. |
| 1.0.1 | Recorded linear `O(N)` scanning requirement for PDF text/operator extraction to avoid quadratic regex backtracking. |
| 1.0.2 | Recorded the expanded dependency-free YAML frontmatter subset (multi-line plain continuations, folded/literal block scalars with chomping, nested mappings, quote-aware inline lists, and block sequences including zero-indent sequences) for Markdown ingestion. |
