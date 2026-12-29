# Erwin first-release data model

## Document Control

| Field | Detail |
|---|---|
| Document | Erwin first-release data model |
| Version | 1.0.5 |
| Status | Draft |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-28 |
| Supersedes | None |

See the [feature entities](spec.md#key-entities), [access rules](../../docs/repository-access.md), [retrieval design](retrieval-design.md) and [HTTP and worker contracts](contracts/interfaces.md). Identifiers below are logical names for the migration and TypeScript contracts.

## PostgreSQL records and Git objects

| Entity | Fields and relationships | Constraints |
|---|---|---|
| Account and Session | Account ID, verified issuer and subject, verified email, activation and approval reference. Session ID, account ID, expiry, revocation and last access. | Unique verified issuer and subject. Active account and current role lookups on protected requests. Session expiry is independent of conversation retention. |
| Membership, RoleGrant and DocumentReadGrant | Account ID, workstream membership; scoped role, workstream, document type and authority reference; explicit document read grant and revocation. | Use the [policy](../../corpus/governance/erwin-access-policy.json). Final authority binds at most one active account. Recheck assignment and resource access whenever exercised. |
| Document and IndexGeneration | Document ID, path, source blob and commit, status, version, class, workstream, retrieval mode, canonical or successor ID. Generation ID, verified Git head, extractor and embedding profile, checkpoint and activation state. | Git is authoritative. Paths and revisions are derived. Changes publish a verified generation transactionally. Keep retrieval eligibility and access scope with the current version. |
| Chunk | Stable chunk ID, document revision and generation IDs, locator, lexical values, optional embedding, profile and availability. | Unique by generation and chunk ID. Store locators and derived search values with no document prose. Rehydrate from the exact Git blob after authorisation. |
| Conversation and Message | Owner account ID, optional `parent_conversation_id` and `branched_from_request_id` (nullable lineage references, `ON DELETE RESTRICT`), optional `archived_at` (`timestamptz`, nullable), Mastra resource and thread IDs, Request ID, Response ID, role, text, timestamps, model ID and citation references. | Each conversation has one owner. PostgreSQL-backed Mastra memory with no automatic conversation expiry. Branching forks a new conversation owned by the same account, copying readable prior turns, citations, attachments and optional compaction checkpoints without modifying the parent conversation. Archived conversations (`archived_at IS NOT NULL`) remain readable, exportable, deletable and unarchivable, and reject new requests, regeneration, compaction and attachment mutations until unarchived. User can view, export and delete their conversations. Persist citation IDs and source revisions separately from rendered links. Recheck source rights before using saved Responses or showing them in an approval Task. A protected Task projection excludes content the viewer cannot access. |
| ConversationCompaction | ID, conversation ID, owner ID, `through_request_id`, `summary_text`, `serving_model`, `source_document_ids`, `created_at`. | Stores an immutable context-compaction checkpoint created via `/compact`. Keeps raw conversation history intact for UI and export. If the owner loses access to any document in `source_document_ids`, the checkpoint is skipped and must not leak revoked content into subsequent prompts. Deleted with its parent conversation. |
| ConversationAttachment | ID, conversation ID, owner ID, filename, mime type, byte size, `classification` (`team` or `workstream`), `text_content`, `created_at`. | Owner-only and strictly scoped to the parent conversation. Capped at 256 KiB of UTF-8 text per attachment and 10 attachments per conversation. Treated as untrusted user-supplied context; excluded from external web search queries when egress policy forbids its classification. Deleted with its parent conversation. |
| UserPreference and WorkstreamContext | Account-scoped preference keys and values, and scoped workstream context with its workstream end date. | Keep user preferences until the owner changes or deletes them. End workstream context when its workstream ends. Apply current document permissions to stored references. |
| DecisionDraft and Approval | Draft ID, requester and human editor IDs, originating conversation and Request IDs, target path, branch, exact candidate revision, policy revision, state and optional PR reference. Approval has draft revision, ordered step, assigned actor, decision, authority reference and timestamp. | No authoritative text in PostgreSQL. One recorded decision per step for the candidate revision. Distinct reviewer and final approver, neither a requester nor editor. An edit clears prior approvals for the new revision. Foreign keys to `conversations` and `requests` use `ON DELETE RESTRICT` so deleting a conversation cannot silently cascade away governance records. |
| Task | Task ID, kind, assigned account, draft revision and step, status, due date and escalation marker. Links to the originating conversation projection. | One current Task per approval step and revision. Missing approved authority holds the draft pending. Notifications and escalations have unique event keys. |
| Programme reference and Dashboard state | Workstream ID, owner, recorded blockers or deliverable status, authorised figure references and Git versions. | Read the ARCH-017 programme state for launch sections. Goals come from the approved Git document. Missing measurements stay unmeasured. Aggregates can be rebuilt. |
| WorkerJob and Notification | Job type, operation key, correlation ID, target revision or Task, retry availability, lease/attempt token and outcome. Notification also stores type, recipient account, receipt reference, and delivery state. | Unique operation key. Complete only against the active claim. Preserve unknown send outcomes for reconciliation. Use a unique urgent key per Task, a daily digest key per recipient and local date, and a single overdue escalation key per Task. |
| AuditEvent and OperationalEvent | Correlation ID, account or actor, initiator, action, authority, resource IDs, source and policy revisions, outcome and timestamp. Operational events carry service, elapsed time and error category. | Audit events are append-only and retained indefinitely. Operational logs rotate after 90 days. Exclude credentials, prompts, passages and raw conversations from operational logs. |

## Decision state transitions

1. **Draft** is a branch revision created by the repository service after validating metadata and scoped write permission.
2. **Pending review** routes the exact revision to an eligible workstream lead. A recommendation advances it to **Pending approval**. A missing reviewer or final approver leaves it pending.
3. **Pending approval** requires the confirmed authority from Decision 0004. Rejection closes the submission. Revision or authorisation changes invalidate affected decisions and stop publication.
4. **Approved for publication** enqueues the exact approved revision. Recheck the current approvals and authority, then merge through the protected pull request. Match the expected head when merging. A conflicting head returns to review. A retry reconciles the actual PR and merge state before taking another Git action.
5. **Authoritative** requires a verified merge to the authoritative branch. The index represents the new status and version after validating the current Git head. Until then, no answer may treat the pending change as approved.

## Retention and revocation

Keep session lifetimes configurable without expiring conversation history. Expire workstream context at the workstream end. Apply the user's view, export and deletion controls to their private conversation data. Preserve required document provenance and audit evidence as references without giving Task viewers a permanent copy of private chat. Re-evaluate every document citation when a grant changes.

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Recorded first-release entities, constraints and the draft publication lifecycle. |
| 1.0.1 | Added `ConversationCompaction` and `ConversationAttachment` entities for Wave 2 `/compact` and conversation-scoped attachments. |
| 1.0.2 | Added nullable `parent_conversation_id` and `branched_from_request_id` lineage fields on `Conversation` for fork-as-conversation branching. |
| 1.0.3 | Added nullable `archived_at` on `Conversation` for read-only conversation archiving. |
| 1.0.4 | Changed `decision_drafts` foreign keys to `conversations` and `requests` to `ON DELETE RESTRICT` and restricted conversation deletion to archived, unreferenced conversations. |
| 1.0.5 | Changed `conversations.parent_conversation_id` and `branched_from_request_id` foreign keys to `ON DELETE RESTRICT` so conversations with child branches cannot be deleted. |
