import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ServerBinding } from '../../repository-service/authorisation.js';
import { searchIndex } from '../../retrieval/search.js';
import { approvedFixturePolicy } from '../fixtures/local.js';
import { buildFixtureGeneration } from '../fixtures/retrieval.js';

const policy = approvedFixturePolicy();
const binding = (roles: ServerBinding['roles'], grants: string[] = []): ServerBinding => ({ accountId: 'a', active: true, roles, workstreams: [], documentReadGrants: grants, roleVersion: 1, currentRoleVersion: 1 });
const team = binding([{ role: 'team_member', workstream: null, documentType: null }]);
const ws = (w: string) => binding([{ role: 'team_member', workstream: w, documentType: null }]);
const restricted = binding([{ role: 'team_member', workstream: null, documentType: null }], ['corpus/qa-counts.xlsx']);

async function ask(q: string, b: ServerBinding, allowDraft = true) {
  const { generation } = await buildFixtureGeneration();
  const { hits } = await searchIndex(generation!, q, { binding: b, policy, allowDraft });
  return hits;
}
const expectHit = (hits: Awaited<ReturnType<typeof ask>>, id: string, status: string, version: string, fact: RegExp) => {
  const h = hits.find((x) => x.citation.documentId === id && fact.test(x.chunk.text));
  assert.ok(h, `expected hit for ${id}`); assert.equal(h.citation.status, status); assert.equal(h.citation.version, version);
  assert.match(h.chunk.text, fact); assert.ok(h.citation.locator);
};

test('Q01-Q11 approved sources (team reader)', async () => {
  expectHit(await ask('What is the approved campus target, including Lagos and the Federal Capital Territory?', team), 'goals', 'Approved', '1.1.0', /40 campuses/);
  expectHit(await ask('What does the approved church-pioneering goal say about graduates and the largest churches?', team), 'goals', 'Approved', '1.1.0', /10,000 churches/);
  expectHit(await ask('What share of graduates does Goal 6 identify, and what change does it seek?', team), 'goals', 'Approved', '1.1.0', /significantly influential leaders/);
  expectHit(await ask('How many Faith Library Publications books does Vision 2040 aim to print and distribute in Nigeria?', team), 'goals', 'Approved', '1.1.0', /Ten million copies/);
  expectHit(await ask('How many books are to be translated into Hausa, and whose books are they?', team), 'goals', 'Approved', '1.1.0', /Fifty books by Brother Hagin/);
  expectHit(await ask('Are the Kainos and Kids and Youth targets separate or combined? Give the figures.', team), 'goals', 'Approved', '1.1.0', /500,000/);
  expectHit(await ask('What geographic coverage and programming does Goal 11 call for?', team), 'goals', 'Approved', '1.1.0', /Nationwide TV and radio/);
  expectHit(await ask('What is the approved geographic and ownership target for real estate?', team), 'goals', 'Approved', '1.1.0', /Permanent ownership/);
  expectHit(await ask('Which workstream name is authoritative for WS04?', team), 'naming', 'Approved', '1.0.0', /Training & Leadership Development/);
  expectHit(await ask('What are the approved names of WS06 and WS07?', team), 'naming', 'Approved', '1.0.0', /Finance, Stewardship & Sustainability/);
  expectHit(await ask('Does the eight-workstream model in the First 100 Days plan govern today?', team), 'naming', 'Approved', '1.0.0', /nine-workstream model governs/);
});

test('Q12-Q17 draft/proposed workstream sources', async () => {
  expectHit(await ask('What numbers does the draft 2026 graduation report record for each level and overall?', ws('WS07')), 'cohort', 'Draft', '1.0.0', /879/);
  expectHit(await ask('Has the cohort report count been confirmed against the official graduation register?', ws('WS07')), 'cohort', 'Draft', '1.0.0', /official graduation register/);
  expectHit(await ask('How often does the draft AfterGrad Leadership Guide say it should be reviewed?', ws('WS05')), 'alumni', 'Draft', '0.2.0', /[Qq]uarterly/);
  expectHit(await ask('What does the draft Campus Expansion Guide say WS03 is supposed to do in the restructuring phase?', ws('WS03')), 'campus', 'Draft', '0.2.0', /design, document and validate/);
  expectHit(await ask('What structure does the Regional Operating Structure memo propose?', ws('WS01')), 'regional', 'Proposed', '0.1', /Six Regional Ministries/);
  expectHit(await ask('In the corrected Execution Plan, what controls the wording and numbering of the goals?', ws('WS01')), 'plan', 'Draft', '0.5', /Goals v1\.1\.0 control/);
});

test('Q18-Q20 synthetic office fixtures; hidden content excluded', async () => {
  expectHit(await ask('Which packet does the synthetic review handover call for?', team), 'qa-handovers', 'Approved', '1.0.0', /packet Mica/);
  const counts = await ask('What is the synthetic Quartz review total in the saved workbook?', restricted);
  expectHit(counts, 'qa-counts', 'Approved', '1.0.0', /D2=23/);
  assert.ok(!counts.some((h) => h.chunk.text.includes('Hidden count')));
  expectHit(await ask('Where does the synthetic review meet according to the visible slide?', ws('WS06')), 'qa-review', 'Approved', '1.0.0', /desk Cedar/);
  assert.ok(!(await ask('Where does the synthetic review meet according to the visible slide?', ws('WS06'))).some((h) => h.chunk.text.includes('Granite')));
});

test('denied replays: no candidates from inaccessible records leak', async () => {
  assert.ok(!(await ask('What numbers does the draft 2026 graduation report record?', team)).some((h) => h.citation.documentId === 'cohort'));
  assert.ok(!(await ask('Where does the synthetic review meet?', ws('WS03'))).some((h) => h.citation.documentId === 'qa-review'));
  assert.ok(!(await ask('What is the synthetic Quartz review total?', team)).some((h) => h.citation.documentId === 'qa-counts'));
  // Approved-only request excludes draft evidence.
  const { generation } = await buildFixtureGeneration();
  const { hits } = await searchIndex(generation!, 'graduation report 879', { binding: ws('WS07'), policy, approvedOnly: true });
  assert.ok(!hits.some((h) => h.citation.documentId === 'cohort'));
});
