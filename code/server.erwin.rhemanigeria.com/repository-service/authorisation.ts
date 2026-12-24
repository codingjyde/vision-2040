// Server-derived CASL authorisation (T009, ARCH-007/008). Rules are compiled
// per grant (role + workstream + documentType preserved), only from server
// records. Assigned Task scope comes only from an injected TaskScope lookup;
// with no lookup it defaults to deny. Callers may never supply task scope.
import { readFile } from 'node:fs/promises';
import { createMongoAbility, subject, type MongoAbility } from '@casl/ability';
import { forbidden, unavailable } from '../common/errors.js';

export type Action = 'read' | 'write' | 'approve';
export interface AccessPolicy {
  version: string; status: string; approval_record: string | null; default_effect: string;
  workstreams: string[]; roles: Record<string, { scope: string }>;
  decision_authorities: Record<string, { max_active_accounts: number }>;
  access_classes: Record<string, Record<Action, { role: string; scope: string }[]>>;
  write_rules: { document_type: string; classification: string; directory: string; extension: string; draft_branch_required: boolean }[];
  workflow: Record<string, boolean | string>;
}
export interface RoleGrant { role: string; workstream: string | null; documentType: string | null }
export interface ServerBinding {
  accountId: string; active: boolean; roles: RoleGrant[];
  workstreams: string[]; documentReadGrants: string[];
  roleVersion: number; currentRoleVersion: number;
  emailVerified?: boolean; issuer?: string | null; subject?: string | null; approvalRecord?: string | null; suspendedAt?: string | null;
}
// Injected Task lookup: returns workstreams from Task records assigned to
// the account. No store yet -> omit, and assigned-task rules deny.
export interface TaskScopeLookup { getAssignedTaskWorkstreams(accountId: string): Promise<string[]> }
export type TaskScopeFn = (accountId: string) => Promise<string[]>;

export interface DocumentSubject { type: 'document'; __caslSubjectType__?: string; classification: string; workstream: string | null; path: string; documentType?: string; }
export function asSubject(doc: Omit<DocumentSubject, 'type' | '__caslSubjectType__'>): DocumentSubject { return subject('document', { type: 'document', ...doc }) as DocumentSubject; }

export function assertApprovedPolicy(policy: AccessPolicy): void {
  if (!policy || policy.default_effect !== 'deny') throw unavailable('Policy default effect must be deny');
  if (policy.status !== 'Approved' || !policy.approval_record) throw unavailable('Policy is not approved');
  if (!policy.access_classes || !policy.workstreams?.length) throw unavailable('Policy is incomplete');
}

export function loadPolicy(path: string): Promise<AccessPolicy> {
  return readFile(path, 'utf8').then((raw) => JSON.parse(raw) as AccessPolicy);
}

export async function resolveAssignedTaskWorkstreams(lookup: TaskScopeLookup | TaskScopeFn | undefined, accountId: string): Promise<string[]> {
  if (!lookup) return []; // default deny: no Task store wired
  return typeof lookup === 'function' ? lookup(accountId) : lookup.getAssignedTaskWorkstreams(accountId);
}

type Rule = { action: Action; subject: 'document'; conditions?: Record<string, unknown> };

export function compileAbility(policy: AccessPolicy, binding: ServerBinding, opts: { assignedTaskWorkstreams?: string[] } = {}): MongoAbility<[Action, DocumentSubject]> {
  assertApprovedPolicy(policy);
  if (!binding.active) throw forbidden('Account inactive');
  if (binding.roleVersion !== binding.currentRoleVersion) throw forbidden('Stale role records');
  const taskWorkstreams = opts.assignedTaskWorkstreams ?? [];
  const rules: Rule[] = [];
  for (const grant of binding.roles) {
    for (const action of ['read', 'write', 'approve'] as Action[]) {
      for (const [classification, classes] of Object.entries(policy.access_classes)) {
        const classRules = classes[action];
        if (!classRules) throw unavailable(`Missing access class rule for ${classification}/${action}`);
        for (const rule of classRules) {
          if (rule.role !== grant.role) continue;
          if (rule.scope === 'team') rules.push({ action, subject: 'document', conditions: { classification } });
          else if (rule.scope === 'workstream_membership') {
            // Scoped to THIS grant's workstream, not every membership.
            // Write is NOT granted here: write permission comes only from
            // policy.write_rules (path gate below), never arbitrary paths.
            if (action === 'write') continue;
            if (grant.workstream) rules.push({ action, subject: 'document', conditions: { classification, workstream: grant.workstream } });
          } else if (rule.scope === 'named_document_grant') for (const path of binding.documentReadGrants) rules.push({ action, subject: 'document', conditions: { classification, path } });
          else if (rule.scope === 'assigned_approval_task') {
            // Task scope intersected with the grant's workstream (if any).
            for (const ws of taskWorkstreams) {
              if (grant.workstream && ws !== grant.workstream) continue;
              rules.push({ action, subject: 'document', conditions: { classification, workstream: ws } });
            }
          } else throw unavailable(`Unknown policy scope: ${rule.scope}`);
        }
      }
    }
  }
  // Write paths: only for contributor/lead grants, scoped to the grant's
  // workstream and, where the grant carries a document type, to matching
  // write rules.
  for (const grant of binding.roles) {
    if (grant.role !== 'workstream_contributor' && grant.role !== 'workstream_lead') continue;
    if (!grant.workstream) continue;
    for (const wr of policy.write_rules) {
      if (grant.documentType && wr.document_type && grant.documentType !== wr.document_type) continue;
      rules.push({ action: 'write', subject: 'document', conditions: { classification: wr.classification, workstream: grant.workstream, path: { $regex: `^${wr.directory}/.*${wr.extension}$` } } });
    }
  }
  return createMongoAbility(rules as never);
}

export async function buildAbility(policy: AccessPolicy, binding: ServerBinding, lookup?: TaskScopeLookup | TaskScopeFn): Promise<MongoAbility<[Action, DocumentSubject]>> {
  return compileAbility(policy, binding, { assignedTaskWorkstreams: await resolveAssignedTaskWorkstreams(lookup, binding.accountId) });
}

// Production path: load the binding from the server store, then compile.
// Fails closed if the store cannot produce a binding.
export async function buildAbilityForAccount(policy: AccessPolicy, store: { loadBinding(accountId: string): Promise<ServerBinding> }, accountId: string, lookup?: TaskScopeLookup | TaskScopeFn): Promise<MongoAbility<[Action, DocumentSubject]>> {
  return buildAbility(policy, await store.loadBinding(accountId), lookup);
}

export function requireAbility(ability: MongoAbility<[Action, DocumentSubject]>, action: Action, subject: DocumentSubject): void {
  if (!ability.can(action, asSubject(subject))) throw forbidden('Access denied');
}
