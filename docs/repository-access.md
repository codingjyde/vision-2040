# Erwin repository access and approvals

## Document Control

| Field | Detail |
|---|---|
| Document | Erwin repository access and approvals |
| Version | 1.0.0 |
| Status | Proposed |
| Owner | Rhema Nigeria |
| Last Updated | 2026-12-22 |
| Supersedes | None |

The [versioned access policy](../corpus/governance/erwin-access-policy.json) implements the proposed first-release rules for ARCH-004 and ARCH-006–009 in the [architecture register](../corpus/organisational-intelligence-platform-architecture/22-architecture-decision-register.md). The [authority decision](../corpus/decisions/0004-erwin-first-release-approval-authority.md) confirms who gives final approval. Keep runtime authorisation closed until a reviewed policy version and approved identity bindings are available.

## Google identity and assignments

Verify the Google ID token server-side through the identity library. Match a provisioned user by the verified issuer and stable Google subject. Keep the verified Google email for roster matching and Task notifications. Activate a binding only after the roster entry and its Google identity are confirmed. Keep bindings, assignments and revocations in PostgreSQL as specified in ARCH-007. [Google guidance on verifying ID tokens](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)

The private account import has an accounts list. Each entry carries the following fields.

| Field | Contents |
|---|---|
| issuer, subject | Canonical Google issuer and verified account identifier. The subject may be null on an inactive entry awaiting verification. |
| google_email | The approved email associated with that Google account. |
| active, approval_record | Whether access is enabled and the reference for the authorised appointment. |
| workstreams | The member's confirmed workstream codes. An empty list is valid for a team member with team-only access. |
| role_grants | Entries with role and authority_record. Workstream grants add workstream. Decision approver grants also add document_type. |

Every active account needs the team_member role. The workstream_contributor and workstream_lead roles require confirmed membership in the same workstream. The decision_approver role is scoped by workstream and document type. Its authority_record must reference [Decision 0004](../corpus/decisions/0004-erwin-first-release-approval-authority.md). The confirmed approver may hold grants for all nine workstreams. Those grants may belong to only one active Google binding. An inactive account, an unknown subject or a missing role grant fails the corresponding access check.

There is no approved roster yet. The first-release decision authority is confirmed, and the Google account binding is pending. Keep real account data in the approved private roster and PostgreSQL, with the Git policy controlling the shape and scope of those assignments.

## Access Classes

| Access Class | Read | Write | Approve |
|---|---|---|---|
| team | Active team members | Outside the first-release write workflow | None through Erwin |
| workstream | Members of the matching workstream. A named final approver can also view the draft on an assigned approval Task during review. | A contributor or lead in the same workstream can request a decision draft and revise their own draft. | The assigned workstream lead recommends. The assigned decision authority gives final approval. |
| restricted | Active team members with an explicit read grant for that document | Outside the first-release write workflow | None through Erwin |

A restricted read grant identifies the account, stable document ID, read action, authority record, and revocation state. Classify individual documents through the existing [corpus metadata contract](corpus-metadata.md). A null or unknown class denies access. For retrieval, check the user's current permissions before ranking or accessing source content. A Task-limited read applies only to that draft on that Task. [OWASP guidance on default denial and per-request checks](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html#deny-by-default)

## Approval workflow

1. The repository service validates the workstream decision draft and its destination before writing to a branch. It uses the workstream class and keeps the draft outside retrieval. It flags mixed source classes for the reviewer and holds drafts that rely on restricted, unclassified or other-workstream sources for controlled review.
2. The assigned workstream lead reviews the exact proposed revision and records a recommendation on the Task.
3. The [confirmed decision authority](../corpus/decisions/0004-erwin-first-release-approval-authority.md) gives final approval on the Task. The requester and any draft editor are ineligible to review or approve that revision. The two steps require distinct human actors. If either step has no eligible assignee, keep the Task pending. A rejection closes the submission without an authoritative commit.
4. Recheck current access and authority before committing. A changed draft invalidates its previous approvals. The service publishes through the controlled workflow after receiving both required decisions. Direct writes to main are disabled. Record the actor, action, authority, draft revision, policy revision and whether a user or agent initiated the operation.

The agent uses the invoking user's permissions. Task decisions require the assigned human reviewer or approver. The approval Task shows the relevant originating conversation under the viewer's current source permissions. Hold the Task if the assignee cannot see evidence required to decide. General conversation sharing follows the first release.

## Validation

CI validates the policy and rejects corpus classifications absent from it. Use the same policy check locally. Use the optional account check on an approved private import before provisioning it. The validator checks the import format and role scope. The onboarding review verifies the identity and authority records.

~~~sh
python -B scripts/check_repository_access.py
python -B scripts/check_repository_access.py --accounts /secure/erwin-accounts.json
~~~

## Revision History

| Version | Summary |
|---|---|
| 1.0.0 | Recorded the proposed Access Classes, account contract, and first-release decision approval chain. |
