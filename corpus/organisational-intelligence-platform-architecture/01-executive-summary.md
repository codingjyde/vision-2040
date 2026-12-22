---
id: organisational-intelligence-platform-architecture-01-executive-summary
title: Executive Summary
purpose: Repository record for Executive Summary.
kind: historical
owner: null
status: null
version: 1.0.1
classification: null
workstream: null
related_documents:
- corpus/organisational-intelligence-platform-architecture/22-architecture-decision-register.md
approval_status: null
review_cycle: null
provenance: Architecture package snapshot dated 2026-12-14.
last_updated: null
retrieval: excluded
---

# Executive Summary

| Field | Detail |
|---|---|
| Version | 1.0.1 |
| Snapshot date | 2026-12-14 |
| Snapshot status | Partial completion (16 of 30 architectural decisions made) |

> This document describes the architecture at the snapshot date. See the [architecture decision register](22-architecture-decision-register.md) for the current decisions and the ARCH-016 amendment.

## Overview

This document provides an executive summary of the architectural discovery and design exercise for the Rhema Nigeria Organisational Intelligence Platform.

## What Was Accomplished

### Architectural Discovery

A comprehensive architectural discovery exercise was conducted covering all 14 discovery areas (A through N) as specified in the assignment. The discovery phase identified:

- 30 architectural questions requiring decisions
- 8 major architectural risks
- Technology evaluation (Mastra, LangGraph, Vercel AI SDK, Semantic Kernel)
- Product scope and boundaries
- User experience requirements
- Knowledge and data architecture requirements
- Security and confidentiality requirements
- Agent architecture requirements
- Programme management architecture requirements

### Quality Assurance

The architectural discovery was reviewed twice by independent reviewers:

1. **First review** identified 8 critical gaps requiring refinement
2. **Refinement pass** addressed all gaps
3. **Second review** confirmed the document was ready for interactive decision-making with 4 minor corrections
4. **Final corrections** applied and verified

### Interactive Decision Process

Sixteen architectural decisions were made during the interactive session:

**Foundation decisions:**
- ARCH-001: Git for documents, database for metadata and state
- ARCH-002: PostgreSQL for operational state, Git for durable outputs
- ARCH-003: Controlled repository service (revised from GitHub API)

**Security and governance:**
- ARCH-004: Hybrid approach (prose for admins, configuration for enforcement)
- ARCH-005: Frontmatter in Git, indexed in database
- ARCH-006: Single repository with per-document access control
- ARCH-007: Google Auth + custom role mapping + CASL
- ARCH-008: Agents inherit all user permissions
- ARCH-009: Workflow engine with configurable approval chains
- ARCH-010: Repository made private (resolved)

**Agent architecture:**
- ARCH-011: Five personas with automatic intent detection
- ARCH-012: Mastra core features (Apache-2.0, no enterprise license)
- ARCH-013: Codex skill independent, platform has own Strategy Agent
- ARCH-014: Mastra memory system with platform governance
- ARCH-015: Hybrid deterministic workflows with agent-assisted steps
- ARCH-016: Single model (GPT 6 Luna) for all tasks, hosted-only

## Key Architectural Decisions

### Knowledge Architecture

- **Git remains the authoritative store** for durable organisational knowledge
- **PostgreSQL database** holds operational state, metadata, user identity, conversation history
- **Synchronisation flows from Git to database** (unidirectional)
- **Git wins on disagreement** if database and Git diverge

### Security Model

- **Single private repository** with per-document access control
- **Repository service** mediates all Git operations with technical enforcement
- **Google Auth** for identity, **CASL** for authorisation
- **Agents inherit all user permissions** (no privilege reduction)
- **Workflow engine** enforces approval requirements

### Agent Architecture

- **Five agent personas** (Knowledge, Programme, Strategy, Governance, Executive Assistant)
- **Automatic intent detection** - Platform routes to appropriate persona
- **Single conversational interface** - Users don't choose personas
- **Composable skills** assigned dynamically based on context
- **Mastra** as orchestration framework (core features only)

### Technology Stack

- **Backend**: Node.js with Mastra for agent orchestration
- **Database**: PostgreSQL for operational state, metadata, memory
- **Version control**: Git for durable knowledge
- **Authentication**: Google OAuth
- **Authorisation**: CASL library
- **AI Model**: GPT 6 Luna (hosted, single model for all tasks)
- **Workflow engine**: Custom deterministic workflows with agent-assisted steps

## Risks and Considerations

### Addressed Risks

1. **Repository visibility** - Resolved (made private)
2. **Governance enforcement** - Addressed through repository service and workflow engine
3. **Access control** - Addressed through CASL and per-document rules
4. **Agent permissions** - Addressed through user permission inheritance

### Remaining Risks

1. **Mastra workflow lease TTL** - May be too short for multi-day approval processes (mitigation: persist state in PostgreSQL independently)
2. **Single model dependency** - All content sent to hosted provider (mitigation: verify provider data policies)
3. **No local inference fallback** - GB10 hardware not used due to reliability concerns
4. **Rapid framework evolution** - Mastra has 2,155 versions (mitigation: pin versions, test carefully)

### Deferred Decisions

Fourteen architectural decisions remain pending:
- Programme management schema and reporting
- KPI tracking and capability validation
- User experience and interaction design
- Search and retrieval architecture
- Deployment and hosting strategy
- Observability and monitoring
- Knowledge capture from conversations

These decisions can be deferred if they don't block initial implementation.

## Recommendations

### For Implementation

1. **Begin with foundational components**:
   - Repository service with access control
   - PostgreSQL schema for operational state
   - Authentication and authorisation (Google Auth + CASL)

2. **Build incrementally**:
   - Start with single persona (Knowledge Agent)
   - Add personas as needed
   - Test workflow engine with simple approval chains

3. **Validate assumptions**:
   - Test Mastra workflow lease behavior with real approval processes
   - Verify GPT 6 Luna data handling policies
   - Test intent detection accuracy

4. **Monitor costs**:
   - Single model (GPT 6 Luna) may be expensive for all tasks
   - Consider revisiting routing if costs become prohibitive

### For Continued Discovery

1. **Complete remaining decisions** before implementation reaches dependencies
2. **Prioritise decisions** that block other work (ARCH-017, ARCH-018, ARCH-022)
3. **Revisit deferred decisions** if implementation reveals new requirements

## Next Steps

1. **Package deliverables** (this exercise)
2. **Return to principal Vision 2040 session** for review and reconciliation
3. **Complete remaining architectural decisions** (14 pending)
4. **Begin implementation planning** based on approved decisions

---

**End of Executive Summary**

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Recorded the 2026-12-14 snapshot. |
| 1.0.1 | Identified the snapshot and linked to the current decision register. |
