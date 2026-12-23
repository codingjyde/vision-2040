import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter, validateRecord, isIndexEligible } from '../../repository-service/document-metadata.js';
import { extractMarkdown } from '../../retrieval/extract-markdown.js';
import { ReconcileState, type CommitEvent } from '../../worker/reconcile-index.js';
import { GenerationStore } from '../../retrieval/generations.js';

const valid = `---\nid: goals\ntitle: Goals\npurpose: Govern.\nkind: document\nowner: Fixture\nstatus: Approved\nversion: 1.0.0\nclassification: team\nworkstream: null\nrelated_documents: []\napproval_status: approved\nreview_cycle: annual\nprovenance: fixture\nlast_updated: "2026-12-22"\nretrieval: default\n---\n# Goals\n40 campuses.\n`;
const ev = (sequence: number, files: CommitEvent['files'], trusted = true, commit = `c${sequence}`): CommitEvent => ({ commit, sequence, trusted, files });
const file = (path: string, blob: string, text: string, extra: Record<string, unknown> = {}) => ({
  path, blob, record: { id: 'goals', title: 'Goals', status: 'Approved', version: '1.0.0', classification: 'team', workstream: null, retrieval: 'default', kind: 'document', ...extra },
  extract: async () => extractMarkdown(text),
});

test('T016 invalid frontmatter and validation parity rules', () => {
  assert.throws(() => parseFrontmatter('# no frontmatter'));
  assert.throws(() => parseFrontmatter('---\nid: x\n'));
  const { record } = parseFrontmatter(valid);
  assert.deepEqual(validateRecord(record, { accessClasses: ['team', 'workstream', 'restricted'] }), []);
  assert.deepEqual(validateRecord({ ...record, status: 'Draft' }, { accessClasses: ['team'] }).some((e) => e.includes('default guidance')), true);
  assert.ok(validateRecord({ ...record, kind: 'scaffold' }, { accessClasses: ['team'] }).some((e) => e.includes('excluded')));
  assert.ok(validateRecord({ ...record, classification: 'secret' }, { accessClasses: ['team'] }).some((e) => e.includes('unknown Access Class')));
  assert.ok(validateRecord({ ...record, id: 'bad id!' }, { accessClasses: ['team'] }).some((e) => e.includes('id must')));
  assert.equal(isIndexEligible(record), true);
  assert.equal(isIndexEligible({ ...record, retrieval: 'excluded' }), false);
  assert.equal(isIndexEligible({ ...record, status: 'Superseded', retrieval: 'excluded' }), false);
  assert.equal(isIndexEligible({ ...record, classification: null }), false);
});

test('T021 reconcile: copy mappings, moves, deletion, reordered events', async () => {
  const state = new ReconcileState(new GenerationStore(), { headResolver: async () => true });
  const dup = file('corpus/copy.md', 'blob-copy', '# Copy\n40 campuses.', { id: 'goals-copy', kind: 'duplicate', canonical: 'corpus/goals.md', retrieval: 'excluded' });
  assert.equal((await state.apply(ev(1, [file('corpus/goals.md', 'blob-1', valid), dup]))).applied, true);
  assert.equal(state.current().manifest.size, 1); // duplicate copy excluded
  // Move: same id/blob, new path keeps identity.
  assert.equal((await state.apply(ev(2, [file('corpus/moved/goals.md', 'blob-1', valid)]))).applied, true);
  assert.equal(state.current().manifest.get('goals')?.path, 'corpus/moved/goals.md');
  // Reordered/duplicate older event cannot restore.
  assert.equal((await state.apply(ev(1, [file('corpus/goals.md', 'blob-1', valid)]))).applied, false);
  // Untrusted head (resolver rejects) ignored.
  const untrusted = new ReconcileState(new GenerationStore(), { headResolver: async () => false });
  assert.equal((await untrusted.apply(ev(3, [file('corpus/moved/goals.md', 'blob-2', valid)]))).applied, false);
  assert.equal(state.current().sequence, 2); // original state untouched
  // Deletion removes the entry.
  assert.equal((await state.apply(ev(3, []))).applied, true);
  assert.equal(state.current().manifest.size, 0);
  // Extraction failure marks unavailable, not stale-ok.
  const failing = { ...file('corpus/goals.md', 'blob-3', valid), extract: async () => { throw new Error('boom'); } };
  await state.apply(ev(4, [failing]));
  assert.equal(state.current().manifest.get('goals')?.state, 'unavailable');
});
