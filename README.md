# Rhema Nigeria Organisational Knowledge Repository

Owner: Rhema Nigeria

Purpose: Provide the entry point for Rhema Nigeria's long-lived organisational knowledge repository.

Status: Initial scaffold

## Overview

This repository uses the Org Kit structure for documenting an organisation.

It is designed to preserve institutional knowledge, reduce duplication, improve discoverability, and support long-term AI-assisted maintenance.

## Core Files

- [AGENTS.md](AGENTS.md) defines how AI and contributors should work in this repository.
- [ORG.md](ORG.md) defines the organisational documentation framework.

## Vision 2040 Leadership Handbook

The first major body of work in this repository is the [Vision 2040 Leadership Handbook](corpus/guides/leadership-handbook/index.md).

It contains draft leadership guides for the nine Vision 2040 workstream leads.

These guides are not ordinary job descriptions. They are designed to support recruitment, onboarding, coaching, performance review, succession planning and knowledge transfer.

## Repository Structure

- [principles/](corpus/principles/index.md) contains enduring organisational principles and decision filters.
- [sources/](corpus/sources/index.md) contains foundational source material and extracted facts.
- [programme/](corpus/programme/index.md) contains programme execution material, including Vision 2040 workstreams, plans, reports, risks, and meeting papers.
- [capabilities/](corpus/capabilities/index.md) contains the enduring organisational capabilities being designed and validated.
- [governance/](corpus/governance/index.md) contains authority, accountability, oversight, and decision rights.
- [policies/](corpus/policies/index.md) contains approved rules and required standards.
- [playbooks/](corpus/playbooks/index.md) contains scenario-based execution guidance.
- [procedures/](corpus/procedures/index.md) contains repeatable step-by-step operating instructions.
- [guides/](corpus/guides/index.md) contains explanatory, developmental, and onboarding material.
- [templates/](corpus/templates/index.md) contains reusable blank document structures.
- [references/](corpus/references/index.md) contains external, historical, or supporting reference material.
- [glossary/](corpus/glossary/index.md) contains authoritative terms and definitions.
- [decisions/](corpus/decisions/index.md) contains decision records and rationale.
- [knowledge/](corpus/knowledge/index.md) contains institutional learning, notes, FAQs, and lessons.
- [registers/](corpus/registers/index.md) contains indexes used to track documents, decisions, policies, sources, and risks.
- [archive/](corpus/archive/index.md) contains superseded and historical material.

## Validation

Check local Markdown links before submitting a change:

```sh
python scripts/check_markdown_links.py
```

The pull request workflow runs this check automatically.
