---
id: organisational-intelligence-platform-architecture-27-handover-report
title: Handover Report
purpose: This report explains what was accomplished during the architectural discovery and design exercise,
  what remains to be done, and what must happen before implementation can commence.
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

# Handover Report

| Field | Detail |
|---|---|
| Version | 1.0.1 |
| Snapshot date | 2026-12-14 |
| Snapshot status | Partial completion (16 of 30 decisions made) |

> This document describes the architecture at the snapshot date. See the [architecture decision register](22-architecture-decision-register.md) for the current decisions and the ARCH-016 amendment.

## Purpose

This report explains what was accomplished during the architectural discovery and design exercise, what remains to be done, and what must happen before implementation can commence.

## What Was Accomplished

### 1. Architectural Discovery

A comprehensive discovery exercise covering all 14 areas (A through N) was completed:

- **Area A (Product Scope)**: Defined as conversational interface to organisational intelligence with governance enforcement
- **Area B (User Experience)**: Identified conversational and conventional interface requirements
- **Area C (Knowledge Architecture)**: Established Git as authoritative store with database for metadata
- **Area D (Data Architecture)**: Defined what resides in Git, database, search index, object storage
- **Area E (Agent Architecture)**: Evaluated orchestration frameworks and agent structure
- **Area F (Retrieval Architecture)**: Identified search and retrieval requirements
- **Area G (Controlled Repository Operations)**: Designed repository service architecture
- **Area H (Governance and Authorisation)**: Defined access control and approval requirements
- **Area I (Security and Confidentiality)**: Identified security requirements and risks
- **Area J (Programme Management)**: Defined programme data requirements
- **Area K (Strategic Intelligence)**: Identified strategic reasoning requirements
- **Area L (Knowledge Capture)**: Defined knowledge extraction requirements
- **Area M (Deployment and Operations)**: Identified deployment considerations
- **Area N (Extensibility)**: Established architectural boundaries for future expansion

### 2. Quality Assurance

Two independent reviews were conducted:

**First review** identified 8 critical gaps:
- Identifier scheme conflicts
- Incomplete register structure
- Missing coverage for areas D, I, J, K, L, N
- Unanswered design questions
- Premature recommendations
- Factual inaccuracies
- Missing security analysis
- Repository visibility treatment

**Refinement pass** addressed all gaps:
- Reconciled identifier scheme (30 ARCH questions)
- Completed register to Section 12 standard
- Covered all 14 discovery areas
- Answered missing design questions
- Reframed recommendations as hypotheses
- Corrected factual errors
- Added comprehensive security analysis
- Elevated repository visibility to blocking prerequisite

**Second review** confirmed readiness with 4 minor corrections:
- ARCH-017 re-scoped to eliminate duplicate with ARCH-002
- ARCH-010 marked as superseded by Part 5 prerequisite process
- Vercel AI SDK and LangGraph characterisations corrected
- Deferral criterion stated for Q17/Q18

**Final corrections** applied and verified.

### 3. Interactive Decision Process

Sixteen architectural decisions were made through interactive discussion:

**Foundation:**
- ARCH-001: Git for documents, database for metadata and state
- ARCH-002: PostgreSQL for operational state, Git for durable outputs
- ARCH-003: Controlled repository service (revised during discussion)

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

### 4. Blocking Prerequisite Resolved

The repository was made private on 2026-12-14, resolving the blocking prerequisite for introducing sensitive institutional intelligence.

## What Remains To Be Done

### 1. Complete Remaining Architectural Decisions

Fourteen decisions remain pending:

**Programme management:**
- ARCH-017: Programme management data schema
- ARCH-018: Programme reporting and dashboard architecture
- ARCH-019: KPI tracking and measurement
- ARCH-020: Capability validation approach

**User experience:**
- ARCH-021: User experience and interaction design
- ARCH-024: Mobile accessibility approach

**Retrieval and search:**
- ARCH-022: Search and retrieval architecture
- ARCH-023: Notification and task management

**Operations:**
- ARCH-025: Deployment and hosting strategy
- ARCH-026: Observability and monitoring
- ARCH-028: Error handling and recovery

**Future considerations:**
- ARCH-027: Local inference integration (if revisited)
- ARCH-029: Extensibility and future modules
- ARCH-030: Knowledge capture from conversations

**Priority for completion:**
- **High**: ARCH-017, ARCH-018, ARCH-022 (block implementation)
- **Medium**: ARCH-021, ARCH-023, ARCH-025, ARCH-026
- **Low**: ARCH-019, ARCH-020, ARCH-024, ARCH-027, ARCH-028, ARCH-029, ARCH-030

### 2. Validate Assumptions

Before implementation, validate:

1. **Mastra workflow lease behaviour**: Test whether 15-second TTL (doubling up to 8x) is sufficient for real approval processes or if state must be persisted independently
2. **GPT 6 Luna data handling**: Verify provider's confidentiality guarantees and data retention policies
3. **Intent detection accuracy**: Test whether automatic routing to personas works reliably
4. **CASL permission model**: Verify CASL can express the required permission structure
5. **Repository service performance**: Test whether the service can handle expected load without becoming a bottleneck

### 3. Refine Implementation Plan

The architectural decisions provide the foundation, but implementation planning requires:

1. **Technology selection within decisions**: Specific libraries, versions, and configurations
2. **Component design**: Detailed design for repository service, workflow engine, agent personas
3. **Database schema**: Concrete PostgreSQL schema for operational state, metadata, memory
4. **API design**: Repository service API, agent interaction API, workflow API
5. **Deployment architecture**: Hosting, scaling, monitoring setup
6. **Testing strategy**: How to test governance enforcement, workflow reliability, agent behaviour

## What Must Happen Before Implementation

### Critical Path

1. **Complete high-priority decisions** (ARCH-017, ARCH-018, ARCH-022)
2. **Validate Mastra limitations** through proof-of-concept or early prototyping
3. **Verify GPT 6 Luna data policies** meet confidentiality requirements
4. **Design repository service** in detail (it's the foundation everything depends on)
5. **Design database schema** for operational state and metadata
6. **Establish development environment** and deployment strategy

### Recommended Sequence

1. **Week 1-2**: Complete high-priority decisions, validate Mastra assumptions
2. **Week 3-4**: Design repository service, database schema, API contracts
3. **Week 5-6**: Build authentication and authorisation (Google Auth, CASL)
4. **Week 7-8**: Build repository service with basic access control
5. **Week 9-10**: Integrate Mastra, build first agent persona (Knowledge Agent)
6. **Week 11-12**: Build workflow engine, test approval workflows
7. **Week 13+**: Add remaining personas, refine intent detection, build UI

### Risk Mitigation

**High-risk decisions already made:**
- ARCH-001 (Git as authoritative store) - Expensive to reverse
- ARCH-003 (Controlled repository service) - Moderately expensive to reverse
- ARCH-012 (Mastra) - Expensive to reverse
- ARCH-016 (Single model) - Easily reversible

**Mitigation strategies:**
- Build repository service with flexibility to adjust access control model
- Use Mastra core features with fallback plans if enterprise features become necessary
- Design model abstraction layer to allow future routing or local inference
- Test approval workflows early to validate workflow lease assumptions

## Implications for Knowledge Migration Programme

The architectural decisions have implications for the Knowledge Migration Programme (KM-01 through KM-09):

1. **Repository is now private** - KM programme can introduce sensitive content safely
2. **Content classification required** - All new documents must be classified (ARCH-005, ARCH-006)
3. **Access control rules needed** - KM programme should define who can access what (ARCH-006)
4. **Metadata schema** - KM programme should populate frontmatter fields consistently (ARCH-005)
5. **Approval workflows** - KM programme integration should use workflow engine (ARCH-009)

**Recommendation**: KM programme should coordinate with platform implementation to ensure compatibility.

## Changes Proposed for Existing Repository

No changes to the repository were made during this exercise (per constraints). However, the architectural decisions imply future changes:

1. **Add metadata schema** to document templates (ARCH-005)
2. **Establish access control configuration** (ARCH-006)
3. **Define approval chain configurations** (ARCH-009)
4. **Create content classification process** (ARCH-010)

These should be implemented as part of platform development, not as separate repository changes.

## Unresolved Questions

1. **Mastra workflow lease**: Will 15-second TTL be sufficient, or must approval state be persisted independently?
2. **GPT 6 Luna costs**: Will single-model approach be affordable at scale, or will routing be necessary?
3. **Intent detection accuracy**: How accurate must automatic persona routing be before users become frustrated?
4. **Repository service performance**: What load can the service handle before it becomes a bottleneck?
5. **User experience**: What is the minimum viable conversational interface before conventional interfaces are needed?

These questions should be resolved during implementation planning or early prototyping.

## Handover to Principal Vision 2040 Session

This package is ready for return to the principal Vision 2040 session for:

1. **Independent review** of architectural decisions
2. **Reconciliation** with Knowledge Migration Programme
3. **Approval** of decisions or request for revision
4. **Implementation planning** based on approved decisions

**Recommended next steps for principal session:**

1. Review the 16 approved decisions for alignment with organisational strategy
2. Identify any decisions that need revision based on organisational context
3. Prioritise completion of remaining 14 decisions
4. Establish implementation timeline and resource allocation
5. Coordinate with Knowledge Migration Programme on timeline and dependencies

---

**End of Handover Report**

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Recorded the 2026-12-14 snapshot. |
| 1.0.1 | Identified the snapshot and linked to the current decision register. |
