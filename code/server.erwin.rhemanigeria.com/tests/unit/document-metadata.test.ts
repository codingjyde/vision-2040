import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter, parseYamlSubset, isIndexEligible } from '../../repository-service/document-metadata.js';

test('parseYamlSubset handles multi-line plain scalar continuations', () => {
  const yaml = [
    'title: Example Document',
    'purpose: Hold durable knowledge for graduate pathways, missions, and',
    '  alumni engagement.',
    'owner: Vision 2040 PMO',
  ].join('\n');
  const parsed = parseYamlSubset(yaml) as Record<string, unknown>;
  assert.equal(parsed.title, 'Example Document');
  assert.equal(parsed.purpose, 'Hold durable knowledge for graduate pathways, missions, and alumni engagement.');
  assert.equal(parsed.owner, 'Vision 2040 PMO');
});

test('parseYamlSubset handles 0-indent block sequences under a mapping key', () => {
  const yaml = [
    'id: doc-1',
    'related_documents:',
    '- docs/a.md',
    '- docs/b.md',
    'approval_status: approved',
  ].join('\n');
  const parsed = parseYamlSubset(yaml) as Record<string, unknown>;
  assert.deepEqual(parsed.related_documents, ['docs/a.md', 'docs/b.md']);
  assert.equal(parsed.approval_status, 'approved');
});

test('parseYamlSubset handles literal and folded block scalars with chomping', () => {
  const yaml = [
    'literal_clip: |',
    '  line one',
    '  line two',
    'literal_strip: |-',
    '  alpha',
    '  beta',
    'folded_clip: >',
    '  first part',
    '  second part',
    '',
    '  next paragraph',
    'folded_strip: >-',
    '  one',
    '  two',
  ].join('\n');
  const parsed = parseYamlSubset(yaml) as Record<string, unknown>;
  assert.equal(parsed.literal_clip, 'line one\nline two\n');
  assert.equal(parsed.literal_strip, 'alpha\nbeta');
  assert.equal(parsed.folded_clip, 'first part second part\nnext paragraph\n');
  assert.equal(parsed.folded_strip, 'one two');
  const emptyKeep = parseYamlSubset('empty_keep: |+\n') as Record<string, unknown>;
  assert.equal(emptyKeep.empty_keep, '');
  const moreIndented = parseYamlSubset('notes: >\n  alpha\n    beta\n  gamma\n') as Record<string, unknown>;
  assert.equal(moreIndented.notes, 'alpha\n  beta\ngamma\n');
});

test('parseYamlSubset handles bare sequence markers, quoted colons, and quoted inline list commas', () => {
  const yaml = [
    'items:',
    '  -',
    '    - a',
    'titles:',
    '  - "Finance: Q4"',
    'tags: ["a,b", c]',
  ].join('\n');
  const parsed = parseYamlSubset(yaml) as Record<string, unknown>;
  assert.deepEqual(parsed.items, [['a']]);
  assert.deepEqual(parsed.titles, ['Finance: Q4']);
  assert.deepEqual(parsed.tags, ['a,b', 'c']);
});

test('parseYamlSubset preserves nested mappings and rejects duplicate keys', () => {
  const nested = parseYamlSubset('outer:\n  inner: 42\n  flag: true\n') as Record<string, unknown>;
  assert.deepEqual(nested, { outer: { inner: 42, flag: true } });
  assert.throws(() => parseYamlSubset('a: 1\na: 2\n'), /Duplicate YAML key: a/);
});

test('parseFrontmatter parses wrapped purpose and eligibility checks classification', () => {
  const doc = [
    '---',
    'id: sample-doc',
    'title: Sample',
    'purpose: Wrapped line one',
    '  and line two.',
    'kind: document',
    'owner: Vision 2040 PMO',
    'status: Draft',
    'version: 1.0.0',
    'classification: null',
    'workstream: WS01',
    'related_documents:',
    '- corpus/sources/workstreams-overview.md',
    'approval_status: unapproved',
    'review_cycle: null',
    'provenance: Repository document.',
    'last_updated: null',
    'retrieval: reference',
    '---',
    '# Body',
  ].join('\n');
  const { record, body } = parseFrontmatter(doc);
  assert.equal(record.purpose, 'Wrapped line one and line two.');
  assert.deepEqual(record.related_documents, ['corpus/sources/workstreams-overview.md']);
  assert.equal(isIndexEligible(record), false);
  assert.equal(isIndexEligible({ ...record, classification: 'team' }), true);
  assert.equal(body.trim(), '# Body');
});
