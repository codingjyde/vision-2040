---
id: organisational-intelligence-platform-architecture-22-architecture-decision-register
title: Architectural Decision Register
purpose: Record Ask Erwin architecture decisions and their implementation references.
kind: document
owner: Rhema Nigeria
status: Draft
version: 1.0.1
classification: restricted
workstream: null
related_documents:
- specs/001-system-architecture/spec.md
approval_status: unapproved
review_cycle: null
provenance: Repository document and Git history.
last_updated: '2026-12-22'
retrieval: reference
---

# Architectural Decision Register

## Document Control

| Field | Detail |
|---|---|
| Document | Architectural Decision Register |
| Version | 1.0.1 |
| Status | Draft |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-22 |
| Supersedes | Version 1.0.0 |

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Recorded the initial architecture decisions as at 2026-12-14. |
| 1.0.1 | Recorded ARCH-017–030 from the dated feature specification and incorporated the approved ARCH-016 amendment. |

## Summary

This register documents the architectural decisions made during the interactive decision process for the Rhema Nigeria Organisational Intelligence Platform. Decisions are recorded for ARCH-001 through ARCH-030. Implementation requirements and acceptance criteria are in the [system architecture feature specification](../../specs/001-system-architecture/spec.md).

## Approved Decisions

### ARCH-001: Authoritative Store for Durable Organisational Knowledge

**Decision**: Alternative 2 - Git for documents, database for metadata and state

**Rationale**: 
- Git provides versioning and auditability for document content
- PostgreSQL database holds metadata, operational state, user identity, conversation history and audit records
- Synchronisation flows from Git to database for derived data
- Database never contains document content that can diverge from Git

**Reversibility**: Expensive to reverse

**Dependencies**: Determines ARCH-002, ARCH-003, data synchronisation strategy, backup and recovery approach

---

### ARCH-002: Authoritative Store for Operational Programme State

**Decision**: Alternative 2 - PostgreSQL for operational state, Git for durable outputs

**Rationale**:
- Operational programme state (deliverables, milestones, tasks, dependencies, risks, KPIs, approvals) resides in PostgreSQL
- Durable outputs (monthly reports, handover packages, lessons learned) are generated from the database and committed to Git as documents
- Database is the operational source of truth
- Git is the historical and narrative source of truth

**Reversibility**: Moderately expensive to reverse

**Dependencies**: Determines ARCH-017, reporting capability, dashboard design

---

### ARCH-003: Agent Access to Repository

**Decision**: Alternative 3 - Controlled repository service

**Revised from**: Initial selection of GitHub API directly (Alternative 2)

**Rationale**:
- Multiple users with different access levels require technical enforcement
- GitHub's permission model is coarse (repository-level only)
- No approval workflow enforcement in GitHub alone
- Repository service provides:
  - User permissions checking before any Git operation
  - Document-level and path-level access control
  - Approval workflow enforcement
  - Complete audit trail of user requests, authority, and context
  - Technical controls independent of agent behaviour

**Reversibility**: Moderately expensive to reverse

**Dependencies**: Determines agent tool design, approval workflow implementation, security model

---

### ARCH-004: Repository Rules in Machine-Readable Form

**Decision**: Alternative 3 - Hybrid (prose for humans, configuration for machines)

**Rationale**:
- Governance documentation (AGENTS.md, ORG.md, principles) is for system administrators, architects, and governance owners who maintain and evolve the system
- Machine-enforceable configuration (access control, approval workflows, document lifecycle) is the source of truth for enforcement
- End users interact through the platform and learn rules through conversation, not by reading documentation
- Prose explains the reasoning; configuration enforces the rules

**Reversibility**: Easily reversible for individual rules

**Dependencies**: Determines how repository service validates document structure, enforces lifecycle states, checks permissions

---

### ARCH-005: Document Metadata Schema

**Decision**: Alternative 3 - Hybrid (frontmatter in Git, indexed in database)

**Rationale**:
- Documents carry YAML frontmatter with metadata fields (owner, purpose, status, version, classification, workstream, related documents, approval status, review cycle, provenance)
- Frontmatter is authoritative and versioned in Git
- Repository service parses frontmatter on commit and updates database index
- Database index enables efficient querying and filtering

**Reversibility**: Moderately expensive to reverse

**Dependencies**: Determines document creation workflow, retrieval architecture, access control model

---

### ARCH-006: Document-Level Confidentiality Enforcement

**Decision**: Single repository with per-document access control rules

**Refinement**: Service that can access all files in a single repo, but grants access on a per-document rules basis

**Rationale**:
- Single private repository maintains cross-referencing naturally
- Access control rules stored in machine-readable configuration (ARCH-004)
- Repository service (ARCH-003) enforces per-document access rules
- More flexible than directory-based control
- Can handle documents that span multiple categories
- Access rules can be granular (read vs write vs approve)

**Reversibility**: Moderately expensive to reverse

**Dependencies**: Determines permission model, user access patterns, cross-reference handling

---

### ARCH-007: User Identity and Role-Based Access

**Decision**: Option 1 - Google Auth for identity + custom role mapping + CASL for authorisation

**Rationale**:
- Users log in with Google accounts (authentication)
- Separate database maps Google email addresses to organisational roles and workstream memberships
- CASL library enforces permissions based on roles and access control rules
- Google accounts don't carry organisational role information, so role mapping is required

**Implementation**:
- Google OAuth for authentication
- Database table: user email → {roles, workstreams, permissions}
- CASL checks permissions before allowing actions
- Repository service enforces per-document access rules (ARCH-006)

**Reversibility**: Moderately expensive to reverse

**Dependencies**: Determines login flow, agent permission inheritance, audit trail design

---

### ARCH-008: Agent Permission Derivation

**Decision**: Alternative 1 - Agent inherits all user permissions

**Rationale**:
- Agents have exactly the same permissions as the user who invoked them
- No privilege reduction for automated actions
- Simpler model - no need to define permission subsets per task type
- Repository service enforces access rules regardless of whether action came from user or agent

**Implications**:
- Users are responsible for what they ask agents to do
- Governance enforcement relies on technical controls (repository service, CASL)
- Audit trail logs whether action was user-initiated or agent-initiated

**Reversibility**: Easily reversible

**Dependencies**: Determines agent tool design, approval workflow, security model

---

### ARCH-009: Approval Workflows in Machine-Enforceable Form

**Decision**: Alternative 3 - Workflow engine with configurable approval chains

**Rationale**:
- Workflow engine interprets approval chain configurations and enforces approval requirements
- Configuration stored in Git for versionability and reviewability
- Predefined common patterns (single approver, multi-level approval, separation of duties)
- Custom chains configurable for specific document types or change categories

**Implementation**:
- Approval chain definitions stored as JSON configuration
- Workflow engine loads appropriate chain based on document type and change category
- Change routed to approvers in sequence
- Change committed only after all required approvals received
- Complete audit trail of approval process

**Reversibility**: Moderately expensive to reverse

**Dependencies**: Determines repository service architecture, approval interface design, document lifecycle management

---

### ARCH-010: Repository Visibility

**Decision**: Make repository private (blocking prerequisite resolved)

**Status**: Resolved - Repository made private on 2026-12-14

**Rationale**:
- Repository was public, creating exposure risk for sensitive institutional intelligence
- Knowledge Migration Programme will introduce confidential content
- Git history is immutable; once publicly exposed, content cannot be un-exposed
- Making repository private is the simplest immediate protection

**Next steps**:
- Medium-term: Implement hybrid model if some content should remain public
- Ongoing: Establish content classification process for all new documents

**Reversibility**: Making repository private is easily reversible, but exposed content cannot be un-exposed

---

### ARCH-011: Agent Persona Structure

**Decision**: Alternative 3 - Three to five agent personas with composable skills, automatic intent detection and routing

**Rationale**:
- Five personas: Knowledge Agent, Programme Agent, Strategy Agent, Governance Agent, Executive Assistant Agent
- Single conversational interface - User doesn't choose personas
- Automatic intent detection - Platform analyses user messages and routes to appropriate persona
- Mid-conversation switching - System can switch personas as topics change
- Composable skills - Personas load relevant skills based on context

**Implementation**:
- Intent detection uses hybrid of rules and ML classification
- Persona context (permissions, skills, system prompt) loaded dynamically
- User sees one assistant, not multiple agents
- Conversation history shared across persona switches

**Reversibility**: Moderately expensive to reverse

**Dependencies**: Determines agent architecture, skill design, permission model, user experience

---

### ARCH-012: Technology Framework for Agent Orchestration

**Decision**: Alternative 1 - Mastra (core features only, Apache-2.0 license)

**Rationale**:
- Mastra v1.89.0 - TypeScript-native agent orchestration framework
- Core capabilities: workflow engine, memory system, PostgreSQL storage adapter, MCP integration
- No enterprise license - using core features only

**Known limitations and mitigations**:
1. **Workflow lease TTL** (15 seconds, doubling up to 8x) - Design approval workflows to persist state in PostgreSQL independently
2. **No enterprise features** - Discover limitations during implementation, revisit if blocker
3. **No built-in access control** - Already building with CASL (ARCH-007) and repository service (ARCH-003)
4. **Rapid evolution** - Pin to specific versions, test updates carefully

**Integration points**:
- Repository service (ARCH-003) - Agents invoke repository operations through service
- CASL authorisation (ARCH-007) - Agents check permissions before actions
- Workflow engine (ARCH-009) - Mastra workflows coordinate with approval workflow engine
- PostgreSQL database (ARCH-002) - Mastra stores workflow state, memory, conversation history

**Reversibility**: Expensive to reverse

---

### ARCH-013: Codex Strategic Advisor Skill Integration

**Decision**: Alternative 1 - Codex skill is independent, platform has its own Strategy Agent

**Rationale**:
- Codex Strategic Advisor skill is not required for the platform
- Platform will have its own Strategy Agent persona (from ARCH-011)
- No coupling to existing Codex skill
- Platform's Strategy Agent designed independently for organisational intelligence platform context

**Reversibility**: Easily reversible

---

### ARCH-014: Agent Memory and Conversation History

**Decision**: Alternative 4 - Mastra's built-in memory system with platform governance

**Rationale**:
- Mastra memory system provides technical foundation (conversation history, observational memory, semantic recall)
- Platform governance layer configures retention policies, user controls, privacy settings
- PostgreSQL storage (aligns with ARCH-002)

**Platform governance features**:
- **Retention policies** - Configure retention by memory type (conversation history: 90 days, user preferences: indefinite, workstream context: until workstream ends)
- **User controls** - Users can view, export, or delete their memory
- **Privacy boundaries** - Memory scoped per user, not shared across users
- **Audit trail** - Memory access and modifications logged

**Reversibility**: Moderately expensive to reverse

**Dependencies**: Determines user experience (personalisation vs isolation), storage architecture, privacy model

---

### ARCH-015: Deterministic Workflows

**Decision**: Alternative 3 - Hybrid (deterministic workflow with agent-assisted steps)

**Rationale**:
- Overall workflow is deterministic (state machine with defined transitions)
- Specific steps within the workflow use agent capabilities (e.g., document generation, content analysis)
- Workflow engine manages state, transitions and actor assignment
- Agent steps are invoked by the workflow, not the other way around

**Example workflow (document approval)**:
1. [Deterministic] User submits document for review
2. [Deterministic] Workflow engine validates document metadata
3. [Agent-assisted] Knowledge Agent analyses document quality
4. [Deterministic] Workflow engine routes to approver based on document type
5. [Agent-assisted] Governance Agent checks compliance with policies
6. [Deterministic] Workflow engine records approval decision
7. [Deterministic] Workflow engine triggers repository commit

**Benefits**:
- Predictable and auditable overall flow
- AI capability where it adds value
- Clear separation of concerns
- Cost-efficient (agents only used when needed)

**Reversibility**: Moderately expensive to reverse

**Dependencies**: Determines workflow architecture, agent architecture, approval process design

---

### ARCH-016: Model Selection and Routing

**Decision**: Use a whitelisted NVIDIA NIM model as the hosted default and GPT 6 Luna via OpenRouter as fallback and permanent back-up. Server-local inference is prohibited.

**Amended**: 2026-12-20. The [approved model amendment](../../docs/arch-016-amendment-byom.md#default-model-and-fallback) supersedes the 2026-12-14 decision to use GPT 6 Luna as the single hosted model.

**Model access**: Bring-your-own-model requests go through the repository service gateway with a versioned whitelist, admin approval, server-side key storage and document access filtering. ARCH-027 defines the treatment of external endpoints.

**Implementation references**: [FR-017](../../specs/001-system-architecture/spec.md#fr-017), [FR-028](../../specs/001-system-architecture/spec.md#fr-028) and [Constitution Principle VI](../../.specify/memory/constitution.md#vi-hosted-models-gateway-enforced).

---

### ARCH-017: Programme management data schema

**Decided**: 2026-12-20

**Decision**: Keep workstream, capability and KPI definitions in Git. Store current programme state in PostgreSQL for workstreams, capabilities, deliverables, milestones, dependencies, risks, KPIs and Tasks. Dashboard aggregates may be materialised if they can be rebuilt from the source records.

**Implementation reference**: [FR-037](../../specs/001-system-architecture/spec.md#fr-037).

---

### ARCH-018: Programme reporting and dashboard architecture

**Decided**: 2026-12-21

**Decision**: Use the ARCH-017 read model for the Dashboard and periodic reports. Show decisions and blockers first, then workstream health, Vision 2040 goal targets and model status. Link figures to their sources. Save periodic reports as Git documents through the approval workflow.

**Implementation reference**: [FR-038](../../specs/001-system-architecture/spec.md#fr-038).

---

### ARCH-019: KPI tracking and measurement

**Decided**: 2026-12-21

**Decision**: Classify KPIs as On target, At risk or Not measured. Validate readings before scoring. Apply category weights within each workstream and show measurement coverage. Report programme-wide counts and assess 2028 readiness at phase gates.

**Implementation reference**: [FR-039](../../specs/001-system-architecture/spec.md#fr-039).

---

### ARCH-020: Capability validation approach

**Decided**: 2026-12-21

**Decision**: Use four maturity levels: Designed, Piloted, Validated and Embedded. The owning workstream supplies the checklist, pilot results and adherence evidence. The PMO or a named approver outside the workstream signs off validation and the audit trail records the decision.

**Implementation reference**: [FR-040](../../specs/001-system-architecture/spec.md#fr-040).

---

### ARCH-021: User experience and interaction design

**Decided**: 2026-12-20

**Decision**: Use a chat-first interface with top-level Dashboard, Conversations and Tasks tabs. Open the same conversation in a dismissible overlay from other pages on desktop. On smaller screens, open the full Conversations page.

**Implementation reference**: [FR-021](../../specs/001-system-architecture/spec.md#fr-021) and [FR-036](../../specs/001-system-architecture/spec.md#fr-036).

---

### ARCH-022: Search and retrieval architecture

**Decided**: 2026-12-20

**Decision**: Combine full-text search and vector embeddings over document chunks. Filter by Access Class before ranking and cite the source document and version. Confirm chunking and embedding selections in the implementation plan.

**Implementation reference**: [FR-034](../../specs/001-system-architecture/spec.md#fr-034).

---

### ARCH-023: Notification and task management

**Decided**: 2026-12-21

**Decision**: Use the Tasks tab as the system of record. Send one Zeptomail email per urgent Task and a daily digest of all outstanding Tasks. Record decisions on the Task and escalate an unactioned overdue Task once to the workstream owner or the PMO.

**Implementation reference**: [FR-041](../../specs/001-system-architecture/spec.md#fr-041).

---

### ARCH-024: Mobile accessibility approach

**Decided**: 2026-12-21

**Decision**: Build a responsive web interface that meets WCAG 2.2 AA. Support reading conversations, the Dashboard and Tasks, sending Requests, and approving or rejecting Tasks on mobile. Keep Project creation, pinning and sharing administration on desktop.

**Implementation reference**: [FR-042](../../specs/001-system-architecture/spec.md#fr-042).

---

### ARCH-025: Deployment and hosting strategy

**Decided**: 2026-12-20

**Decision**: Deploy the monorepo on one VPS in Docker, with one PostgreSQL instance and access to the Git store over SSH. Include PostgreSQL backups and the Git remote in deployment planning. Name an owner for patching and uptime before go-live.

**Implementation reference**: [FR-035](../../specs/001-system-architecture/spec.md#fr-035).

---

### ARCH-026: Observability and monitoring

**Decided**: 2026-12-21

**Decision**: Use correlation IDs across request handling, retrieval, model gateway activity, repository errors and approval transitions. Monitor service health and queue depth. Alert for downtime, repeated fallback and queue growth. Keep operational logs for 90 days and audit records indefinitely. Keep credentials, raw prompts and conversation content out of operational logs.

**Implementation reference**: [FR-045](../../specs/001-system-architecture/spec.md#fr-045).

---

### ARCH-027: Model endpoints and local inference

**Decided**: 2026-12-21

**Decision**: Allow external endpoints, including one hosted on a user’s machine, through the same bring-your-own-model gateway, vault, whitelist, access filtering and audit controls. Server-local inference is prohibited. Record reachability failures and fall back to the default model.

**Implementation reference**: [FR-044](../../specs/001-system-architecture/spec.md#fr-044).

---

### ARCH-028: Error handling and recovery

**Decided**: 2026-12-21

**Decision**: Report failures by category, preserve Requests if saving a change fails, and leave pending approvals and Tasks intact. Use the correlation ID for idempotent retries, audit recovery actions and label degraded answers.

**Implementation reference**: [FR-046](../../specs/001-system-architecture/spec.md#fr-046).

---

### ARCH-029: Extensibility and future modules

**Decided**: 2026-12-21

**Decision**: Route future modules and integrations through the repository service with the invoking user’s permissions. Record a new architecture decision for changes affecting access, models, retention or schema. Apply the existing requirements for citations, gateway use, approvals and audit.

**Implementation reference**: [FR-047](../../specs/001-system-architecture/spec.md#fr-047).

---

### ARCH-030: Knowledge capture from conversations

**Decided**: 2026-12-21

**Decision**: Offer a capture for the user to accept or dismiss. Accepted captures become versioned drafts subject to approval, with provenance and the strictest classification of cited sources. Flag mixed classifications for review. Default to reactive suggestions and let each user opt into proactive suggestions.

**Implementation reference**: [FR-043](../../specs/001-system-architecture/spec.md#fr-043).

---

## Decision Dependencies Map

**Foundation decisions** (made):
- ARCH-001 → Determines ARCH-002, ARCH-003
- ARCH-002 → Determines ARCH-017, reporting, dashboards
- ARCH-003 → Determines agent tools, approval workflows, security model

**Security and governance** (made):
- ARCH-004 → Determines repository service validation
- ARCH-005 → Determines document workflow, retrieval, access control
- ARCH-006 → Determines permission model, user access
- ARCH-007 → Determines login flow, permission inheritance
- ARCH-008 → Determines agent tool design
- ARCH-009 → Determines approval interface, lifecycle management
- ARCH-010 → Resolved (repository private)

**Agent architecture** (made):
- ARCH-011 → Determines skill design, user experience
- ARCH-012 → Determines implementation approach
- ARCH-013 → Independent (Codex skill separate)
- ARCH-014 → Determines memory architecture
- ARCH-015 → Determines workflow design
- ARCH-016 → Determines model access pattern

**Implementation dependencies**:
- ARCH-017 depends on ARCH-002 for programme state.
- ARCH-018 and ARCH-019 use the ARCH-017 model for reporting and KPI status.
- ARCH-022 depends on ARCH-001, ARCH-005 and ARCH-006 for versioned sources, metadata and access filtering.
- ARCH-025 must support the ARCH-016 hosted model arrangement.
- ARCH-027 applies the ARCH-016 gateway rules to external endpoints.
- ARCH-030 relies on ARCH-005, ARCH-006 and ARCH-009 for provenance, classification and approval.

---

## Notes

1. **Repository visibility** was addressed as a blocking prerequisite before the formal decision process
2. **ARCH-003 was revised** during the decision process when multiple users and access levels were discussed
3. **ARCH-012** specifies core features only (no enterprise license)
4. **ARCH-016** and **ARCH-027** record the current model routing and external endpoint rules
5. All decisions should be revisited if implementation reveals blocking constraints

---

**End of Decision Register**