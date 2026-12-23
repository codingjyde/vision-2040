# Pilot Inputs (T007 tracking stub)

Status: Proposed. Owner: Rhema Nigeria. Version 1.0.0.

Inputs still required before T031 (pilot rollout):

- Pilot roster: approved account bindings and verified Google subjects for each workstream.
- Source classifications: access class (team / workstream / restricted) for every pilot source.
- Hosted-provider approvals: NVIDIA NIM and OpenRouter gateway approvals (ARCH-016).

Nothing here authorises access. Provisioning requires an approval record.

Known limitation: pending Google logins (`InMemoryPendingLogins`) are held
in process memory only. They do not survive restarts and are not shared
across web instances, so a multi-instance or rolling restart drops
in-flight logins and the user must retry. Single-instance pilot only; a
shared pending-login store is a follow-up.
