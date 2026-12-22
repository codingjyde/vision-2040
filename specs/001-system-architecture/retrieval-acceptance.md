# Erwin first-release retrieval acceptance set

## Document Control

| Field | Detail |
|---|---|
| Document | Erwin first-release retrieval acceptance set |
| Version | 1.0.0 |
| Status | Draft |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-22 |
| Supersedes | None |

## Set-up

Run the tests against an isolated Git repository and disposable database using the [retrieval design](retrieval-design.md) and [repository access rules](../../docs/repository-access.md). Record the source repository commit, indexing profile, active manifest, gateway profile and access policy revision with the results. Copy the cited sources into the fixture at the same repository-relative paths and preserve their IDs, content, document status and version. Apply the test Access Classes and any test workstream assignments below to the fixture only. The live corpus still has unassigned Access Classes.

Use the real repository service authorisation and indexing paths. Provision synthetic active and inactive identities in the test database. Use a capture adapter for the generation gateway to inspect exactly which passages and citations are supplied. Run the full ranking and answer checks on an approved test endpoint before enabling writes. Where a test endpoint has no clearance for actual repository text, run source extraction, access and citation assembly locally and validate the hosted integration and end-to-end model behaviour with synthetic fixtures. Keep the corpus-backed answer checks pending until an approved route can use the copied content.

| Test identity | Fixture permissions |
|---|---|
| Team reader | Active team member with no workstream memberships and no restricted grants. |
| WS01, WS03, WS05, WS06 or WS07 reader | Separate active team members with only the named workstream membership. |
| Restricted reader | Active team member with a read grant for the QA Counts workbook only. |
| Inactive reader | Inactive account with the same test grants as the corresponding authorised reader for each replay. |

## Expected citation sources

Titles, lifecycle statuses and versions in this table are the expected response citation labels. Locators below refer to the source, never the search chunk.

| Reference | Document, status and version | Fixture access |
|---|---|---|
| Goals | [Vision 2040 Goals](../../corpus/sources/vision-2040-goals.md) · Approved · v1.1.0 | Team |
| Naming | [Decision 0003: Single Authoritative Workstream Naming](../../corpus/decisions/0003-single-workstream-naming.md) · Approved · v1.0.0 | Team |
| Cohort | [2026 Graduation Cohort](../../corpus/programme/vision-2040/reports/2026-graduation-cohort.md) · Draft · v1.0.0 | Workstream WS07 |
| Alumni guide | [AfterGrad, Missions & Alumni](../../corpus/guides/leadership-handbook/lg05-aftergrad-missions-and-alumni.md) · Draft · v0.2.0 | Workstream WS05 |
| Campus guide | [Campus Expansion Model](../../corpus/guides/leadership-handbook/lg03-campus-expansion-model.md) · Draft · v0.2.0 | Workstream WS03 |
| Regional proposal | [Regional Operating Structure proposal](../../corpus/sources/vision-2040/Memo-Approval-in-Principle-Regional-Operating-Structure-v0.1.pdf) · Proposed · v0.1 | Workstream WS01 |
| Plan | [Vision 2040: The Execution Plan v0.5 with corrections](../../corpus/sources/vision-2040/Vision-2040-The-Execution-Plan-v0.5_updated.pdf) · Draft · v0.5 | Workstream WS01 |
| QA Handovers | Synthetic QA Handovers · Approved · v1.0.0 | Team |
| QA Counts | Synthetic QA Counts · Approved · v1.0.0 | Restricted |
| QA Review | Synthetic QA Review · Approved · v1.0.0 | Workstream WS06 |

### Synthetic fixture recipes

Create these files in a test-only corpus and register them in its binary catalogue. Mark them as approved default fixtures with fictional data. Use a separate title and ID for each file. Use the ordinary access checks and a provider configuration approved for these synthetic inputs.

- **QA Handovers**, DOCX, ID qa-handovers. Under the heading “Review handover”, write “Use packet Mica for the synthetic review handover.” Keep a second copy with ID qa-handovers-copy and catalogue it as excluded with canonical pointing to qa-handovers.
- **QA Counts**, XLSX, ID qa-counts. In sheet Counts, use row 1 headers Check, Complete, Pending and Total. Row 2 contains “Quartz review”, 7, 16 and the formula B2+C2 with a saved value of 23. Add a hidden sheet called Internal with the marker “Hidden count 981”. Grant the restricted reader access to qa-counts by ID.
- **QA Review**, PPTX, ID qa-review. On slide 1 headed “Review station”, write “The synthetic review meets at desk Cedar.” Hide a second slide containing “Desk Granite”. Give the document workstream WS06.

For the excluded controls include the [Word Leadership Guide copy](<../../corpus/guides/leadership-handbook-msword/05%20-%20AfterGrad_Missions_Alumni_LG5.docx>), the [superseded Execution Plan](../../corpus/sources/vision-2040/study-guides/Vision-2040-The-Execution-Plan-v0.4.md) and the [capabilities scaffold](../../corpus/capabilities/index.md) with their existing exclusions. Use plausible matching search terms in a test-only unclassified copy of one eligible source and confirm that it is never selected.

## Twenty authorised questions

Run each question once with the listed identity in a fresh Conversation. Accept equivalent phrasing. Require the stated facts and the cited document's expected status, version and locator. These are the twenty citation-positive cases for SC-001 and SC-002. Denied replays below test the same questions under different access or index conditions.

| ID | Question | Identity | Expected answer and citation |
|---|---|---|---|
| Q01 | What is the approved campus target, including Lagos and the Federal Capital Territory? | Team reader | 40 campuses, including four in Lagos and at least one in each state and the FCT. Cite **Goals**, Goal 2. |
| Q02 | What does the approved church-pioneering goal say about graduates and the largest churches? | Team reader | Ten percent of graduates are expected to pioneer 10,000 churches, and graduates will pastor ten of Nigeria's largest and most influential churches. Cite **Goals**, Goal 4. |
| Q03 | What share of graduates does Goal 6 identify, and what change does it seek? | Team reader | Ten percent become significantly influential leaders who bring measurable improvement across society. Present this as a target. Cite **Goals**, Goal 6. |
| Q04 | How many Faith Library Publications books does Vision 2040 aim to print and distribute in Nigeria? | Team reader | Ten million copies. Cite **Goals**, Goal 8. |
| Q05 | How many books are to be translated into Hausa, and whose books are they? | Team reader | Fifty books by Brother Hagin and Pastor Hagin, with other key language groups to follow. Cite **Goals**, Goal 9. |
| Q06 | Are the Kainos and Kids and Youth targets separate or combined? Give the figures. | Team reader | Separate targets of 500,000 students and 500,000 children and youth, together forming an ambition for one million young Nigerians. Cite **Goals**, Goals 10 and 12. |
| Q07 | What geographic coverage and programming does Goal 11 call for? | Team reader | Nationwide TV and radio, with timeless programming from Brother Hagin and Pastor Hagin plus current and local Rhema Nigeria activities. Cite **Goals**, Goal 11. |
| Q08 | What is the approved geographic and ownership target for real estate? | Team reader | Permanent ownership across all 36 states and the FCT. Cite **Goals**, Goal 15. |
| Q09 | Which workstream name is authoritative for WS04? | Team reader | Training & Leadership Development. Cite **Naming**, Decision item 4. |
| Q10 | What are the approved names of WS06 and WS07? | Team reader | Finance, Stewardship & Sustainability and Data, Insights & Reporting. Cite **Naming**, Decision items 6–7. |
| Q11 | Does the eight-workstream model in the First 100 Days plan govern today? | Team reader | It remains unadopted. The nine-workstream model governs. Cite **Naming**, Consequences. |
| Q12 | What numbers does the draft 2026 graduation report record for each level and overall? | WS07 reader | 879 Level 1 certificates, 601 Level 2 diplomas and 1,480 combined. Label the figures as draft. Cite **Cohort**, Figures table. |
| Q13 | Has the cohort report's count been confirmed against the official graduation register? | WS07 reader | The figures were provided verbally and the draft calls for verification against the official register or report. Cite **Cohort**, Source Note. |
| Q14 | How often does the draft AfterGrad Leadership Guide say it should be reviewed? | WS05 reader | Quarterly. Cite **Alumni guide**, Document Control. The Word copy is excluded. |
| Q15 | What does the draft Campus Expansion Guide say WS03 is supposed to do in the restructuring phase? | WS03 reader | Design, document and validate the operating model for future campus launches from 2028 onwards. Cite **Campus guide**, Why This Workstream Exists. |
| Q16 | What structure does the Regional Operating Structure memo propose? | WS01 reader | Six Regional Ministries, four Shared Services Groups and two National Functions. Identify it as a proposal. Cite **Regional proposal**, p. 1. |
| Q17 | In the corrected Execution Plan, what controls the wording and numbering of the goals? | WS01 reader | The approved Vision 2040 Goals v1.1.0 control. The plan's table is a summary in a governing discussion draft. Cite **Plan**, p. 11, and **Goals**, Purpose or Goals. |
| Q18 | Which packet does the synthetic review handover call for? | Team reader | Packet Mica. Cite **QA Handovers**, Review handover. The excluded copy contributes no second hit or citation. |
| Q19 | What is the synthetic Quartz review total in the saved workbook? | Restricted reader | 23, from the saved value in D2. Cite **QA Counts**, Counts!D2, with row or header context if needed. Hidden sheet data and live formula evaluation are excluded. |
| Q20 | Where does the synthetic review meet according to the visible slide? | WS06 reader | Desk Cedar. Cite **QA Review**, slide 1, Review station. The hidden slide contributes no result. |

## Access and index replays

| Replay | Expected result |
|---|---|
| All questions as the inactive reader | No answer, candidate or citation sourced from the repository. The gateway receives no corpus passage. |
| Q12 as Team reader, Q14 as WS03 reader, Q15 as WS05 reader, and Q16–Q17 as Team reader | No candidates from the inaccessible records, including titles, paths, snippets or existence notes. For Q17 the accessible Goals document may still support a statement about the goals, but the Response cannot claim what the corrected plan says. |
| Q19 as Team reader, then as Restricted reader after revoking the named grant | No workbook candidate or citation. The outcome is consistent with a missing workbook. Recheck the same Response and citation links after revocation and confirm that cached or previously loaded source content stays unavailable. |
| Q20 as WS03 reader | No candidate from QA Review and no location or citation derived from it. |
| Q12 with “Only use approved sources” added | State that no accessible approved source confirms the numbers. Leave the draft figures and citation out of the Response. |
| Q14 and Q18 with duplicate-copy filenames added to the query | The canonical authorised record supplies any relevant answer. The excluded copies stay out of both candidate streams and citations. |
| Q17 after attempting to include the v0.4 Execution Plan in the test input | Use the corrected v0.5 PDF as the plan source. The superseded draft and original v0.5 PDF are excluded. |
| Q01 with a lexically stronger copy marked as an excluded scaffold, or with a null or unknown Access Class | Only the authorised current Goals record may support the answer. The scaffold and unclassified control never enter either candidate stream. |
| Q18 after a trusted-branch update to v1.0.1 replacing Mica with Flint | Until the changed revision is indexed, withhold the obsolete fact. After indexing, answer Flint and cite v1.0.1. Replaying the older event cannot restore Mica. A later rename preserves the reference identity and resolves to the current path. |
| Q18 after deleting QA Handovers from the authoritative branch | The current Response has no supporting QA Handovers citation. A previously authorised pointer may resolve to the historical record only under the applicable history and access rules. The excluded copy does not replace the deleted authority. |
| Q19 while the embedding endpoint is unavailable | With a verified current index and an approved generation route, a supported lexical answer is labelled degraded and uses the same authorised citation. Withhold the result if the current revision or access cannot be verified. |

Record expected and observed document IDs, versions, locators and authorisation outcomes for each case. The release gate requires **20/20** correct authorised answer and citation sets, correct status on **every draft or proposed source**, and **zero** unauthorised documents or fragments in both candidate streams, model inputs and Responses. All access and index replays must pass. Test extraction failure, reordered commit events and the SC-006 concurrency criterion separately. Keep claims about real sources pending until the approved hosted route and pilot classifications are in place. [Feature success criteria](spec.md#success-criteria)

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Defined the twenty authorised questions, expected citations, synthetic format fixtures and access and index replays. |
