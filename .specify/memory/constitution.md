<!-- Sync Impact Report
Version change: (template) -> 1.0.0, then 1.0.0 -> 1.0.1 (PATCH: conversation
retention corrected from 90 days to indefinite, per user decision 2026-12-20),
then 1.0.1 -> 1.1.0 (MINOR: Principle VI amended from single hosted model
to hosted models, gateway-enforced, with NVIDIA NIM default, GPT 6 Luna
fallback, and BYOM whitelist gate, per user decision 2026-12-20)
Added principles: I. Git Is the Authoritative Store; II. Enforce Through the
Repository Service; III. Frontmatter Is the Metadata Contract;
IV. Agents Inherit User Permissions; V. Deterministic Workflows, Agent-Assisted
Steps; VI. Hosted Models, Gateway-Enforced
Added sections: Technology Constraints; Development Workflow
Removed sections: None
Deferred items: ARCH-017 to ARCH-030 remain pending and are not encoded as
principles. They are recorded in corpus/organisational-intelligence-platform-
architecture/22-architecture-decision-register.md and must be decided before
the dependent specs are written.
-->

# Ask Erwin Constitution

## Core Principles

### I. Git Is the Authoritative Store

Durable document content MUST live in Git and be versioned and auditable
there. PostgreSQL MUST hold only metadata, operational state, user identity,
conversation history, and audit records. Synchronisation flows from Git to
the database. The database MUST NEVER hold document content that can diverge
from Git. Durable outputs generated from operational state MUST be committed
back to Git as documents. The repository MUST remain private.
(ARCH-001, ARCH-002, ARCH-010)

### II. Enforce Through the Repository Service

All agent and user access to the repository MUST go through the controlled
repository service. The service MUST check permissions before any Git
operation, enforce document-level and path-level access control, enforce
approval workflows, and record a complete audit trail. Governance MUST be
hybrid: prose in `AGENTS.md`, `ORG.md` and principles for humans, and
machine-readable configuration as the source of truth for enforcement.
GitHub permissions alone MUST NOT be treated as enforcement.
(ARCH-003, ARCH-004, ARCH-006, ARCH-009)

### III. Frontmatter Is the Metadata Contract

Every significant document MUST carry YAML frontmatter in Git, versioned
with the document, containing at minimum owner, purpose, status, version,
classification, workstream, related documents, approval status, review
cycle, and provenance. The repository service MUST parse frontmatter on
commit and update the database index. Retrieval, access control, and
status filtering MUST be based on this frontmatter, never on filename or
folder alone. Drafts and scaffolds MUST be filterable from approved
guidance.
(ARCH-005)

### IV. Agents Inherit User Permissions

Agents MUST have exactly the permissions of the user who invoked them. No
privilege reduction and no privilege escalation is permitted. Enforcement
relies on technical controls — the repository service and CASL — and the
audit trail MUST record whether an action was user-initiated or
agent-initiated. Identity MUST be Google OAuth, with a database mapping
from email to roles and workstream memberships, and CASL for authorisation.
(ARCH-007, ARCH-008)

### V. Deterministic Workflows, Agent-Assisted Steps

Workflows MUST be deterministic state machines with defined transitions.
Agents MAY be used only for steps inside a workflow, invoked by the
workflow engine, never the other way around. Approval chains MUST be
configurable, stored in Git, and a change MUST be committed only after all
required approvals. Approval state MUST be persisted independently of any
framework lease. The platform MUST expose one conversational interface
with the five personas — Knowledge, Programme, Strategy, Governance, and
Executive Assistant — with automatic intent detection and mid-conversation
switching. The Codex Strategic Advisor skill is independent and MUST NOT be
coupled to the platform.
(ARCH-009, ARCH-011, ARCH-013, ARCH-015)

### VI. Hosted Models, Gateway-Enforced

All agent tasks MUST use hosted models only; local inference is prohibited.
The server default is a whitelisted NVIDIA NIM model via build.nvidia.com,
with GPT 6 Luna via OpenRouter as fallback and permanent back-up, switchable
without a code change. Every Response MUST identify which model answered.
Users MAY bring their own model (BYOM) only through the repository service
gateway, under a versioned whitelist gate with admin approval, server-side
vaulted keys, and access filtering enforced at the gateway. The gateway MUST
enforce the NVIDIA 40 requests/minute limit by queuing, and fall back to
GPT 6 Luna on a 429, timeout, or throttling response. Content sent to a
hosted provider MUST respect the provider's confidentiality and retention
policies, and classification MUST still be enforced at the repository
service level. There is no local fallback.
(ARCH-016, as amended 2026-12-20)

## Technology Constraints

- Backend MUST be Node.js with Mastra core features only (Apache-2.0, no
  enterprise license). Mastra MUST be pinned to a specific version.
- The server MUST be a single Node.js monorepo with logical modules
  (`web/`, `repository-service/`, `retrieval/`, `agents/`, `worker/`,
  `common/`) selected by a `MODE` environment variable. Physical
  microservice splitting MUST be deferred until a measured scaling or
  fault-isolation need is demonstrated.
- Operational state MUST live in PostgreSQL; Mastra memory MUST be
  PostgreSQL-backed with platform governance: conversations MUST last
  indefinitely with no automatic expiry, user preferences indefinite,
  workstream context until the workstream ends, per-user scoping, and
  user view/export/delete controls.
- British English MUST be used in all documents, specs, and user-facing
  text. New documents start at version 1.0.0. Only the user authorises
  releases and major versions.
- The repository MUST be treated as one body of knowledge: a single source
  of truth per concept, relative Markdown links, and cross-references
  rather than duplication.

## Development Workflow

- Spec Kit MUST be used for feature work: constitution first, then
  `$speckit-specify`, `$speckit-plan`, `$speckit-tasks`,
  `$speckit-implement`, and `$speckit-converge`, reviewing each artifact
  before the next.
- Every spec MUST cite the ARCH decisions it implements, and every
  implementation MUST cite the spec it satisfies.
- No feature MUST be implemented from an undecided ARCH-017–030 item
  without first recording that decision in the decision register.
- Pull requests MUST pass the link check and frontmatter validation, and
  MUST verify compliance with this constitution.
- Chat submissions MUST create drafts on a branch via the repository
  service. Direct writes to `main` by agents or chat are prohibited.

## Governance

This constitution supersedes other practices where they conflict. It is
amended only through a documented change, approved by the user, with a
Sync Impact Report recording the version change and affected principles.
Amendments use semantic versioning: MAJOR for incompatible governance or
principle removals or redefinitions, MINOR for new principles or
materially expanded guidance, PATCH for clarifications and wording.
Runtime development guidance lives in `AGENTS.md` and `ORG.md`; where
those conflict with this constitution, this constitution prevails and the
conflict MUST be raised rather than resolved silently.

**Version**: 1.0.1 | **Ratified**: 2026-12-20 | **Last Amended**: 2026-12-20
