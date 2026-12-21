# Conflict Register

## Document Control

| Field | Detail |
|-------|--------|
| Document | Conflict Register |
| Version | 1.0.0 |
| Status | Draft |
| Owner | Repository steward |
| Last Updated | 2026-12-20 |
| Supersedes | None |

## Purpose

This register captures conflicts found while mining the ChatGPT export
at `C:\Users\jide\Downloads\JydeGPT` into this repository. Conflicts are
captured, not resolved during the import. Mining continues; the user
reviews this register after the import is finished, and resolutions
happen in a separate working session.

A conflict is any pair of documents whose guidance disagrees: different
definitions of the same term, contradictory governance or decision
rights, competing frameworks, superseded material still presented as
current, or a mined item that contradicts an existing document.

## Rules

1. Record every conflict found, with an ID (`CONFLICT-001`, ...).
2. Do not stop mining to resolve a conflict.
3. Do not edit either document to resolve it during the import.
4. When a conflict is later resolved, update its status in this
   register in the same change that fixes the documents, and log the
   resolution in [change-log.md](change-log.md).

## Register

| ID | Documents involved | Description | Current winner and why | Status |
|----|--------------------|-------------|------------------------|--------|
| CONFLICT-001 | `corpus/sources/vision-2040-goals.md` (v1.0.0, Approved); `corpus/sources/vision-2040/RHEMA-Nigeria-Vision-2040.pdf` (deck, 18 December 2025, appearing in the ChatGPT conversation of 2026-12-13) | The updated deck differs from the approved goals document: Goal 4 no longer explicitly states the 10% graduate requirement; Goal 6 omits the explicit reference to measurable improvement in every area of society; Goal 11 explicitly requires nationwide television and radio coverage; Goals 10 and 12 are framed as a combined ambition of one million young Nigerians formed on the Word before choosing a career; Goal 15 explicitly includes the FCT and emphasises permanent ownership over rented presence. The deck also introduces Rhema DNA (two pillars, eight marks) and twelve values, which have no authoritative definition in the repository. | Resolved 2026-12-21: the approved goals document governs, amended to v1.1.0 with the deck additions (nationwide Goal 11, FCT and permanent ownership Goal 15, combined one-million framing for Goals 10 and 12). Goal 4 retained the 10% graduate requirement and Goal 6 retained measurable improvement. Rhema DNA and values recorded as Draft in corpus/sources/rhema-dna-and-values.md. | Resolved |
| CONFLICT-002 | `corpus/sources/workstreams-overview.md`; `corpus/programme/vision-2040/workstreams/index.md`; `corpus/sources/workstream-kpi-framework-summary.md`; Leadership Guides LG02, LG04, LG06, LG07, LG08, LG09 | Six workstream names differed between documents: the overview used Organisation Design & Capability, Finance, Stewardship & Sustainability, Data, Insights & Reporting, Communications, Brand & Engagement, Training, Leadership & Formation and Publications, Translation & Knowledge Resources, while the programme index and KPI framework summary used Organisation Structure, Finance & Funding, Data & Reporting, Media & Communications, Training & Leadership Development and Publications & Translation. | Resolved 2026-12-21: one authoritative set adopted. WS02 Organisation Design & Capability, WS04 Training & Leadership Development, WS06 Finance, Stewardship & Sustainability, WS07 Data, Insights & Reporting, WS08 Communications, Branding & Engagement, WS09 Publications, Translation & Knowledge Resources. Folders renamed, all references and links updated, working names dropped. See corpus/decisions/0003-single-workstream-naming.md. | Resolved |
| CONFLICT-003 | `corpus/sources/vision-2040/Vision-2040-The-Execution-Plan-v0.1.pdf`; `corpus/sources/vision-2040/Vision-2040-The-Execution-Plan-v0.3.pdf`; `corpus/sources/vision-2040/study-guides/Vision-2040-The-Execution-Plan-v0.4.md`; `corpus/sources/vision-2040/Vision-2040-The-Execution-Plan-v0.5.pdf` | Four versions exist: the authentic v0.1 (128 pages, expanded first edition), the preserved v0.3 PDF, the v0.4 chat text (2026-12-16, financial transformation chapter and 2027-2028 priorities), and the authentic v0.5 (81 pages, 21 December 2026, Management Discussion Draft, prepared by Rev. Jide Lawal). Version numbering is not a simple chain: v0.1 is an expanded first edition, not an ancestor of v0.3. | v0.5 is the latest version and governs as the current draft. No version is approved. v0.1, v0.3 and v0.4 are preserved as earlier drafts. | Open |
| CONFLICT-004 | `corpus/sources/vision-2040/Memo-Approval-in-Principle-Regional-Operating-Structure-v0.1.pdf`; `corpus/sources/vision-2040/management-retreat-2026-study-guides.md`; `corpus/sources/vision-2040/restructuring-and-regional-structure.md` | The memo proposes six Regional Ministries, four Shared Services Groups and two National Functions. Approval was stated in chat on 2026-12-15 as not yet approved, then corrected the same evening to verbal approval in principle by the National Director. No written approval is recorded. | Resolved 2026-12-21: unapproved. Verbal approval in principle only. The existing structure remains in effect; the proposal must not be presented as approved. The restructuring summary was corrected to match. | Resolved |
| CONFLICT-005 | `corpus/programme/vision-2040/reports/rbtc/international-rbtc-monthly-register.md`; `corpus/sources/vision-2040/IRBTC-2026-09-September-Report.pdf`; unrecorded communication dated 5 December 2026 | The September 2026 IRBTC figures (11 operating campuses, 11,688 students, 3,852 graduates) are the agreed baseline. A communication dated 5 December 2026 reported 13 campuses and 11,900 students, which the study guide work left unverified. February 2026 figures (9 campuses, 11,036 students) were superseded as a baseline but retained for comparison. | Resolved 2026-12-21: September 2026 figures govern. The December figures have no source located (no report, message, or file in the repository or the ChatGPT export) and must not be used until verified against a source. February 2026 figures remain superseded, retained for comparison. | Resolved |
| CONFLICT-006 | `corpus/sources/vision-2040/RHEMA-Nigeria-Vision-2040.pdf`; `corpus/sources/vision-2040/RHEMA-Nigeria-Vision-2040-alternative-design-A.pdf`; `corpus/sources/vision-2040/RHEMA-Nigeria-Vision-2040-alternative-design-B.pdf` | Three distinct versions of the Vision 2040 presentation deck exist. The preserved file (1,386,917 bytes, 13 pages) appeared in the ChatGPT conversation of 2026-12-13. It was not presented; the register previously recorded it as presented, which was wrong. The other two are 6-page alternative designs, both dated 18 December 2025. | Resolved 2026-12-21: all three versions preserved in the repository. The 13-page version remains the working deck; the two 6-page designs are preserved as alternatives. No version is approved. | Resolved |
| CONFLICT-007 | `corpus/sources/workstreams-overview.md`; `corpus/programme/vision-2040/workstreams/index.md`; `corpus/sources/workstream-kpi-framework-summary.md`; First 100 Days action plan (2026-12-17); `corpus/sources/vision-2040/first-100-days-and-financial-baseline.md` | The repository defines nine workstreams, including Data, Insights & Reporting as its own workstream. The First 100 Days plan and the Financial Analysis conversation (2026-12-17) use eight workstreams: Data, Insights & Reporting is folded into Governance & Leadership, Campus Expansion becomes Campus Expansion & Pioneer Model, and Finance, Stewardship & Sustainability becomes Finance & Partnership Funding, coordinated by a Strategy & Vision 2040 function. | Resolved 2026-12-21: the nine-workstream model governs. The eight-workstream model is a decision recorded in chat but not adopted; its precondition (formal approval of the Regional Operating Structure) is not met, as resolved in CONFLICT-004. The First 100 Days plan remains a source summary, not governing structure. Revisit only if the Regional Operating Structure is formally approved. | Resolved |
| CONFLICT-008 | `corpus/sources/vision-2040/Reverse-Engineering-Vision-2040-Study-Guide-v0.2.pdf`; upload named `Reverse-Engineering Vision 2040 - Study Guide v1.1.pdf` in the ChatGPT export | The same file (identical SHA-256) was uploaded under two version labels: v0.2 and v1.1. The chat work consolidated the guide as v0.2. | The preserved file is labelled v0.2, matching the consolidation work. The v1.1 label appears to be a rename of the same file, not a revised edition. | Open |

## Revision History

| Version | Summary |
|---------|---------|
| 1.0.0 | Initial draft. Created at the start of the ChatGPT export mining session. |
| 1.0.1 | First six conflicts recorded from the first mining family (goals, execution plan, operating system, workstream review). |
| 1.0.2 | CONFLICT-007 (nine versus eight workstreams) and CONFLICT-008 (study guide v0.2 and v1.1 labels) recorded from the second mining family (First 100 Days, financial analysis, leadership training). |
| 1.0.8 | CONFLICT-007 resolved: nine-workstream model governs; eight-workstream plan recorded but not adopted. |
| 1.0.7 | CONFLICT-006 resolved: all three deck versions preserved (13-page working deck plus two 6-page alternative designs recovered from the export). |
| 1.0.6 | CONFLICT-005 resolved: September 2026 IRBTC baseline governs; December figures unverified, no source located. |
| 1.0.5 | CONFLICT-004 resolved: Regional Operating Structure declared unapproved (verbal approval in principle only); restructuring summary corrected. |
| 1.0.4 | CONFLICT-002 resolved: single authoritative workstream naming set adopted (see decision 0003); six names unified, folders renamed. |
| 1.0.3 | CONFLICT-001 resolved: goals document amended to v1.1.0 (nationwide Goal 11, FCT and permanent ownership Goal 15, combined one-million framing Goals 10 and 12; Goal 4 retained 10%, Goal 6 retained measurable improvement); Rhema DNA and values recorded as Draft in corpus/sources/rhema-dna-and-values.md. |
