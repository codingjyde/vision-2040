---
id: organisational-intelligence-platform-architecture-readme
title: Rhema Nigeria Organisational Intelligence Platform Architecture
purpose: Repository record for Rhema Nigeria Organisational Intelligence Platform Architecture.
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

# Rhema Nigeria Organisational Intelligence Platform Architecture

| Field | Detail |
|---|---|
| Version | 1.0.1 |
| Snapshot date | 2026-12-14 |
| Snapshot status | Partial completion (16 of 30 architectural decisions made) |

> This document describes the architecture at the snapshot date. See the [architecture decision register](22-architecture-decision-register.md) for the current decisions and the ARCH-016 amendment.

## Overview

This package contains the architectural discovery and design deliverables for the Rhema Nigeria Organisational Intelligence Platform.

The platform is intended to be a conversational interface to organisational intelligence with governance enforcement, enabling authorised members of Rhema Nigeria to interact with the organisation's knowledge, programme and operating systems.

## Package Contents

### Core Documents

1. **README.md** - This file
2. **01-executive-summary.md** - Executive summary of the architectural exercise
3. **22-architecture-decision-register.md** - Complete register of architectural decisions (16 approved, 14 pending)
4. **27-handover-report.md** - Handover report explaining what was accomplished and what remains

### Supporting Documents

The following documents are referenced in the architecture but not yet completed:

- 02-product-vision.md
- 03-product-scope.md
- 04-user-personas-and-use-cases.md
- 05-architecture-principles.md
- 06-functional-requirements.md
- 07-non-functional-requirements.md
- 08-system-architecture.md
- 09-knowledge-architecture.md
- 10-data-architecture.md
- 11-agent-architecture.md
- 12-retrieval-architecture.md
- 13-repository-service-architecture.md
- 14-governance-and-authorisation.md
- 15-security-and-confidentiality.md
- 16-programme-management-architecture.md
- 17-knowledge-capture-architecture.md
- 18-user-experience-architecture.md
- 19-technology-decisions.md
- 20-deployment-and-operations.md
- 21-development-roadmap.md
- 23-risks-and-assumptions.md
- 24-unresolved-questions.md
- 25-knowledge-migration-implications.md
- 26-repository-change-proposals.md

These documents can be developed based on the approved architectural decisions.

## Key Architectural Decisions

### Foundation

- **ARCH-001**: Git for documents, database for metadata and state
- **ARCH-002**: PostgreSQL for operational state, Git for durable outputs
- **ARCH-003**: Controlled repository service mediates all Git operations

### Security and Governance

- **ARCH-004**: Hybrid approach (prose for admins, configuration for enforcement)
- **ARCH-005**: Frontmatter in Git, indexed in database
- **ARCH-006**: Single repository with per-document access control
- **ARCH-007**: Google Auth + custom role mapping + CASL
- **ARCH-008**: Agents inherit all user permissions
- **ARCH-009**: Workflow engine with configurable approval chains
- **ARCH-010**: Repository made private (resolved)

### Agent Architecture

- **ARCH-011**: Five personas with automatic intent detection
- **ARCH-012**: Mastra core features (Apache-2.0, no enterprise license)
- **ARCH-013**: Codex skill independent, platform has own Strategy Agent
- **ARCH-014**: Mastra memory system with platform governance
- **ARCH-015**: Hybrid deterministic workflows with agent-assisted steps
- **ARCH-016**: Single model (GPT 6 Luna) for all tasks, hosted-only

## Status

### Completed

- ✅ Architectural discovery covering all 14 areas (A through N)
- ✅ Two independent quality reviews with refinement passes
- ✅ All critical gaps addressed
- ✅ Blocking prerequisite resolved (repository made private)
- ✅ 16 of 30 architectural decisions made through interactive process

### Pending

- ⏳ 14 architectural decisions remain to be made
- ⏳ Supporting architecture documents not yet developed
- ⏳ Implementation planning not yet started

## Next Steps

1. **Review and approve** the 16 architectural decisions
2. **Complete remaining decisions** (prioritise ARCH-017, ARCH-018, ARCH-022)
3. **Develop supporting documents** based on approved decisions
4. **Validate assumptions** (Mastra lease behaviour, GPT 6 Luna policies)
5. **Plan implementation** with detailed component design

## Usage

This package is intended for:

1. **Principal Vision 2040 session** - For review, reconciliation, and approval
2. **Implementation teams** - As foundation for platform development
3. **Knowledge Migration Programme** - To ensure compatibility with migration activities

## Notes

- No changes were made to the existing repository (per assignment constraints)
- This package should not be committed to GitHub
- All decisions should be revisited if implementation reveals blocking constraints
- British English is used throughout

## Contact

For questions about this architectural discovery exercise, contact the Vision 2040 PMO.

---

**End of README**

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Recorded the 2026-12-14 snapshot. |
| 1.0.1 | Identified the snapshot and linked to the current decision register. |
